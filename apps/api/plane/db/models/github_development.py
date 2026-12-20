# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""
GitHub "Development" integration.

A workspace admin connects a GitHub repository and pastes the generated webhook
URL + secret into the repository's webhook settings. Incoming branch, commit and
pull request events are linked to work items whose key (e.g. ``WEB-123``) appears
in the branch name, commit message or pull request title.
"""

# Python imports
import secrets

# Django imports
from django.db import models

# Module imports
from .base import BaseModel
from .project import ProjectBaseModel


def generate_github_webhook_secret():
    return "plane_gh_" + secrets.token_hex(24)


class GithubRepositoryConnection(BaseModel):
    workspace = models.ForeignKey(
        "db.Workspace", on_delete=models.CASCADE, related_name="github_repository_connections"
    )
    owner = models.CharField(max_length=255)
    name = models.CharField(max_length=255)
    # Lower-cased "owner/name", used to match incoming webhook payloads
    full_name = models.CharField(max_length=511)
    webhook_secret = models.CharField(max_length=255, default=generate_github_webhook_secret)
    is_active = models.BooleanField(default=True)
    last_delivery_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "GitHub Repository Connection"
        verbose_name_plural = "GitHub Repository Connections"
        db_table = "github_repository_connections"
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=["workspace", "full_name"],
                condition=models.Q(deleted_at__isnull=True),
                name="github_repo_conn_unique_full_name_when_deleted_at_null",
            )
        ]

    def __str__(self):
        return f"{self.workspace_id} <{self.full_name}>"

    @property
    def url(self):
        return f"https://github.com/{self.owner}/{self.name}"


class ProjectGithubAutomation(ProjectBaseModel):
    """Per-project state transitions driven by pull request events."""

    is_enabled = models.BooleanField(default=False)
    pr_opened_state = models.ForeignKey(
        "db.State", on_delete=models.SET_NULL, null=True, blank=True, related_name="github_pr_opened_automations"
    )
    pr_merged_state = models.ForeignKey(
        "db.State", on_delete=models.SET_NULL, null=True, blank=True, related_name="github_pr_merged_automations"
    )

    class Meta:
        verbose_name = "Project GitHub Automation"
        verbose_name_plural = "Project GitHub Automations"
        db_table = "project_github_automations"
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(
                fields=["project"],
                condition=models.Q(deleted_at__isnull=True),
                name="project_github_automation_unique_when_deleted_at_null",
            )
        ]

    def __str__(self):
        return f"{self.project_id} <github automation>"


class IssueDevelopmentLink(ProjectBaseModel):
    class Kind(models.TextChoices):
        BRANCH = "branch", "Branch"
        COMMIT = "commit", "Commit"
        PULL_REQUEST = "pull_request", "Pull Request"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        DRAFT = "draft", "Draft"
        MERGED = "merged", "Merged"
        CLOSED = "closed", "Closed"
        NONE = "", "None"

    issue = models.ForeignKey("db.Issue", on_delete=models.CASCADE, related_name="development_links")
    connection = models.ForeignKey(
        "db.GithubRepositoryConnection", on_delete=models.CASCADE, related_name="development_links"
    )
    kind = models.CharField(max_length=20, choices=Kind.choices)
    # branch name, commit sha or pull request number
    ref = models.CharField(max_length=512)
    title = models.TextField(blank=True, default="")
    url = models.TextField(blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, blank=True, default="")
    author_login = models.CharField(max_length=255, blank=True, default="")
    author_avatar_url = models.TextField(blank=True, default="")
    metadata = models.JSONField(default=dict)
    event_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "Issue Development Link"
        verbose_name_plural = "Issue Development Links"
        db_table = "issue_development_links"
        ordering = ("-event_at", "-created_at")
        constraints = [
            models.UniqueConstraint(
                fields=["issue", "connection", "kind", "ref"],
                condition=models.Q(deleted_at__isnull=True),
                name="issue_development_link_unique_ref_when_deleted_at_null",
            )
        ]

    def __str__(self):
        return f"{self.issue_id} <{self.kind}:{self.ref}>"
