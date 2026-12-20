# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Third party imports
from rest_framework import serializers

# Module imports
from plane.db.models import GithubRepositoryConnection, IssueDevelopmentLink, ProjectGithubAutomation, State
from .base import BaseSerializer


class GithubRepositoryConnectionSerializer(BaseSerializer):
    url = serializers.CharField(read_only=True)
    links_count = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = GithubRepositoryConnection
        fields = [
            "id",
            "owner",
            "name",
            "full_name",
            "url",
            "webhook_secret",
            "is_active",
            "last_delivery_at",
            "links_count",
            "created_at",
            "created_by",
        ]
        read_only_fields = [
            "id",
            "owner",
            "name",
            "full_name",
            "webhook_secret",
            "last_delivery_at",
            "created_at",
            "created_by",
        ]


class ProjectGithubAutomationSerializer(BaseSerializer):
    pr_opened_state = serializers.PrimaryKeyRelatedField(queryset=State.objects.all(), allow_null=True, required=False)
    pr_merged_state = serializers.PrimaryKeyRelatedField(queryset=State.objects.all(), allow_null=True, required=False)

    class Meta:
        model = ProjectGithubAutomation
        fields = ["id", "project", "is_enabled", "pr_opened_state", "pr_merged_state", "updated_at"]
        read_only_fields = ["id", "project", "updated_at"]

    def validate(self, attrs):
        project_id = self.context["project_id"]
        for field in ("pr_opened_state", "pr_merged_state"):
            state = attrs.get(field)
            if state is not None and str(state.project_id) != str(project_id):
                raise serializers.ValidationError({field: "State must belong to this project."})
        return attrs


class IssueDevelopmentLinkSerializer(BaseSerializer):
    repository = serializers.CharField(source="connection.full_name", read_only=True)

    class Meta:
        model = IssueDevelopmentLink
        fields = [
            "id",
            "kind",
            "ref",
            "title",
            "url",
            "status",
            "author_login",
            "author_avatar_url",
            "metadata",
            "event_at",
            "repository",
        ]
        read_only_fields = fields
