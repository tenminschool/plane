# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

from django.urls import path

from plane.app.views import (
    GithubRepositoryConnectionDetailEndpoint,
    GithubRepositoryConnectionEndpoint,
    GithubRepositoryConnectionSecretEndpoint,
    GithubWebhookReceiverEndpoint,
    IssueDevelopmentLinkEndpoint,
    ProjectGithubAutomationEndpoint,
)

urlpatterns = [
    path(
        "workspaces/<str:slug>/github/repositories/",
        GithubRepositoryConnectionEndpoint.as_view(),
        name="github-repository-connections",
    ),
    path(
        "workspaces/<str:slug>/github/repositories/<uuid:pk>/",
        GithubRepositoryConnectionDetailEndpoint.as_view(),
        name="github-repository-connection",
    ),
    path(
        "workspaces/<str:slug>/github/repositories/<uuid:pk>/regenerate-secret/",
        GithubRepositoryConnectionSecretEndpoint.as_view(),
        name="github-repository-connection-secret",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/github/automation/",
        ProjectGithubAutomationEndpoint.as_view(),
        name="project-github-automation",
    ),
    path(
        "workspaces/<str:slug>/projects/<uuid:project_id>/issues/<uuid:issue_id>/development/",
        IssueDevelopmentLinkEndpoint.as_view(),
        name="issue-development-links",
    ),
    # Public: GitHub delivers webhooks here, authenticated by HMAC signature
    path(
        "integrations/github/webhook/<uuid:connection_id>/",
        GithubWebhookReceiverEndpoint.as_view(),
        name="github-webhook-receiver",
    ),
]
