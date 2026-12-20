# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Python imports
import json
import logging

# Django imports
from django.db import IntegrityError
from django.db.models import Count
from django.utils import timezone

# Third party imports
from rest_framework import status
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

# Module imports
from plane.app.permissions import ROLE, allow_permission
from plane.app.serializers import (
    GithubRepositoryConnectionSerializer,
    IssueDevelopmentLinkSerializer,
    ProjectGithubAutomationSerializer,
)
from plane.bgtasks.github_development_task import process_github_development_events
from plane.db.models import (
    GithubRepositoryConnection,
    IssueDevelopmentLink,
    ProjectGithubAutomation,
    Workspace,
)
from plane.db.models.github_development import generate_github_webhook_secret
from plane.utils.github_development import (
    SUPPORTED_GITHUB_EVENTS,
    build_development_events,
    parse_repository_full_name,
    verify_github_signature,
)
from ..base import BaseAPIView

logger = logging.getLogger("plane.api")

# GitHub caps webhook payloads at 25MB; anything larger is not a GitHub delivery
MAX_WEBHOOK_BODY_BYTES = 25 * 1024 * 1024


class GithubRepositoryConnectionEndpoint(BaseAPIView):
    def get_connections(self, slug):
        return GithubRepositoryConnection.objects.filter(workspace__slug=slug).annotate(
            links_count=Count("development_links", distinct=True)
        )

    @allow_permission(allowed_roles=[ROLE.ADMIN], level="WORKSPACE")
    def get(self, request, slug):
        serializer = GithubRepositoryConnectionSerializer(self.get_connections(slug), many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @allow_permission(allowed_roles=[ROLE.ADMIN], level="WORKSPACE")
    def post(self, request, slug):
        parsed = parse_repository_full_name(request.data.get("repository", ""))
        if not parsed:
            return Response(
                {"error": "Enter the repository as owner/name or its GitHub URL."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        owner, name = parsed
        workspace = Workspace.objects.get(slug=slug)
        try:
            connection = GithubRepositoryConnection.objects.create(
                workspace=workspace,
                owner=owner,
                name=name,
                full_name=f"{owner}/{name}".lower(),
            )
        except IntegrityError:
            return Response(
                {"error": "This repository is already connected."},
                status=status.HTTP_409_CONFLICT,
            )
        connection = self.get_connections(slug).get(pk=connection.id)
        return Response(GithubRepositoryConnectionSerializer(connection).data, status=status.HTTP_201_CREATED)


class GithubRepositoryConnectionDetailEndpoint(BaseAPIView):
    @allow_permission(allowed_roles=[ROLE.ADMIN], level="WORKSPACE")
    def patch(self, request, slug, pk):
        connection = GithubRepositoryConnection.objects.get(workspace__slug=slug, pk=pk)
        serializer = GithubRepositoryConnectionSerializer(
            connection, data={"is_active": request.data.get("is_active")}, partial=True
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_200_OK)

    @allow_permission(allowed_roles=[ROLE.ADMIN], level="WORKSPACE")
    def delete(self, request, slug, pk):
        connection = GithubRepositoryConnection.objects.get(workspace__slug=slug, pk=pk)
        IssueDevelopmentLink.objects.filter(connection_id=connection.id).delete(soft=False)
        connection.delete(soft=False)
        return Response(status=status.HTTP_204_NO_CONTENT)


class GithubRepositoryConnectionSecretEndpoint(BaseAPIView):
    @allow_permission(allowed_roles=[ROLE.ADMIN], level="WORKSPACE")
    def post(self, request, slug, pk):
        connection = GithubRepositoryConnection.objects.get(workspace__slug=slug, pk=pk)
        connection.webhook_secret = generate_github_webhook_secret()
        connection.save(update_fields=["webhook_secret", "updated_at", "updated_by"])
        return Response(GithubRepositoryConnectionSerializer(connection).data, status=status.HTTP_200_OK)


class ProjectGithubAutomationEndpoint(BaseAPIView):
    @allow_permission(allowed_roles=[ROLE.ADMIN, ROLE.MEMBER])
    def get(self, request, slug, project_id):
        automation = ProjectGithubAutomation.objects.filter(workspace__slug=slug, project_id=project_id).first()
        if not automation:
            return Response(
                {
                    "id": None,
                    "project": str(project_id),
                    "is_enabled": False,
                    "pr_opened_state": None,
                    "pr_merged_state": None,
                },
                status=status.HTTP_200_OK,
            )
        return Response(ProjectGithubAutomationSerializer(automation).data, status=status.HTTP_200_OK)

    @allow_permission(allowed_roles=[ROLE.ADMIN])
    def patch(self, request, slug, project_id):
        automation = ProjectGithubAutomation.objects.filter(workspace__slug=slug, project_id=project_id).first()
        serializer = ProjectGithubAutomationSerializer(
            automation, data=request.data, partial=True, context={"project_id": project_id}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save(project_id=project_id)
        return Response(serializer.data, status=status.HTTP_200_OK)


class IssueDevelopmentLinkEndpoint(BaseAPIView):
    @allow_permission(allowed_roles=[ROLE.ADMIN, ROLE.MEMBER, ROLE.GUEST])
    def get(self, request, slug, project_id, issue_id):
        links = (
            IssueDevelopmentLink.objects.filter(
                workspace__slug=slug,
                project_id=project_id,
                issue_id=issue_id,
                connection__is_active=True,
            )
            .select_related("connection")
            .order_by("-event_at", "-created_at")
        )
        return Response(IssueDevelopmentLinkSerializer(links, many=True).data, status=status.HTTP_200_OK)


class GithubWebhookReceiverEndpoint(APIView):
    """
    Public endpoint GitHub delivers webhooks to. Authenticated by the
    per-connection HMAC secret instead of a Plane session.
    """

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request, connection_id):
        connection = GithubRepositoryConnection.objects.filter(pk=connection_id).first()
        if not connection:
            return Response({"error": "Unknown connection"}, status=status.HTTP_404_NOT_FOUND)

        body = request.body
        if len(body) > MAX_WEBHOOK_BODY_BYTES:
            return Response({"error": "Payload too large"}, status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE)

        if not verify_github_signature(connection.webhook_secret, body, request.headers.get("X-Hub-Signature-256")):
            return Response({"error": "Invalid signature"}, status=status.HTTP_401_UNAUTHORIZED)

        if not connection.is_active:
            return Response({"status": "connection disabled"}, status=status.HTTP_202_ACCEPTED)

        event = request.headers.get("X-GitHub-Event", "")
        try:
            payload = json.loads(body or b"{}")
        except ValueError:
            return Response({"error": "Invalid JSON payload"}, status=status.HTTP_400_BAD_REQUEST)

        repository = (payload.get("repository") or {}).get("full_name", "")
        if repository and repository.lower() != connection.full_name:
            return Response(
                {"error": f"Webhook is for {repository}, but this connection is {connection.full_name}."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        connection.last_delivery_at = timezone.now()
        connection.save(update_fields=["last_delivery_at"], disable_auto_set_user=True)

        if event == "ping":
            return Response({"status": "pong"}, status=status.HTTP_200_OK)
        if event not in SUPPORTED_GITHUB_EVENTS:
            return Response({"status": "ignored"}, status=status.HTTP_202_ACCEPTED)

        events = [
            e
            for e in build_development_events(event, payload)
            if e["keys"] or e["action"] == "delete" or e.get("prune_stale")
        ]
        if events:
            process_github_development_events.delay(str(connection.id), events)
        return Response({"status": "accepted", "events": len(events)}, status=status.HTTP_202_ACCEPTED)
