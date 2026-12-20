# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

# Python imports
import json
import logging

# Django imports
from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

# Third party imports
from celery import shared_task

# Module imports
from plane.bgtasks.issue_activities_task import issue_activity
from plane.db.models import (
    GithubRepositoryConnection,
    Issue,
    IssueDevelopmentLink,
    Project,
    ProjectGithubAutomation,
    StateGroup,
)
from plane.utils.exception_logger import log_exception
from plane.utils.github_development import AUTOMATION_PR_MERGED, AUTOMATION_PR_OPENED

logger = logging.getLogger("plane.worker")

# A work item already in one of these groups is never moved by "PR opened"
PR_OPENED_SKIP_GROUPS = {StateGroup.COMPLETED.value, StateGroup.CANCELLED.value}
# A cancelled work item is never moved by "PR merged"
PR_MERGED_SKIP_GROUPS = {StateGroup.CANCELLED.value}


def resolve_work_items(workspace_id, keys):
    """Map ``(IDENTIFIER, sequence_id)`` pairs to work items in the workspace."""
    if not keys:
        return []
    identifiers = {identifier for identifier, _ in keys}
    projects = {
        project.identifier.upper(): project.id
        for project in Project.objects.filter(
            workspace_id=workspace_id, identifier__in=identifiers, archived_at__isnull=True
        )
    }
    work_items = []
    for identifier, sequence_id in keys:
        project_id = projects.get(identifier)
        if not project_id:
            continue
        work_item = (
            Issue.objects.filter(project_id=project_id, sequence_id=sequence_id, is_draft=False)
            .select_related("state")
            .first()
        )
        if work_item:
            work_items.append(work_item)
    return work_items


def _parse_event_at(value):
    if not value:
        return timezone.now()
    parsed = parse_datetime(value) if isinstance(value, str) else value
    return parsed or timezone.now()


def upsert_link(connection, work_item, event):
    defaults = {
        "project_id": work_item.project_id,
        "title": event["title"],
        "url": event["url"],
        "status": event["status"],
        "author_login": event["author_login"],
        "event_at": _parse_event_at(event.get("event_at")),
        "metadata": event.get("metadata") or {},
    }
    # Avatars are only present on some events; keep the one we already have
    if event.get("author_avatar_url"):
        defaults["author_avatar_url"] = event["author_avatar_url"]
    try:
        with transaction.atomic():
            IssueDevelopmentLink.objects.update_or_create(
                issue_id=work_item.id,
                connection_id=connection.id,
                kind=event["kind"],
                ref=event["ref"],
                defaults=defaults,
            )
    except IntegrityError:
        # A concurrent delivery created the same link; the next delivery updates it
        logger.info("Duplicate development link skipped", extra={"ref": event["ref"]})


def apply_state_automation(connection, work_item, trigger):
    automation = (
        ProjectGithubAutomation.objects.filter(project_id=work_item.project_id, is_enabled=True)
        .select_related("pr_opened_state", "pr_merged_state")
        .first()
    )
    if not automation:
        return

    if trigger == AUTOMATION_PR_OPENED:
        target_state, skip_groups = automation.pr_opened_state, PR_OPENED_SKIP_GROUPS
    elif trigger == AUTOMATION_PR_MERGED:
        target_state, skip_groups = automation.pr_merged_state, PR_MERGED_SKIP_GROUPS
    else:
        return

    if target_state is None or target_state.project_id != work_item.project_id:
        return
    if work_item.state_id == target_state.id:
        return
    if work_item.state is not None and work_item.state.group in skip_groups:
        return

    # The admin who connected the repository is recorded as the actor
    actor_id = connection.created_by_id
    if actor_id is None:
        return

    previous_state_id = work_item.state_id
    work_item.state = target_state
    work_item.updated_by_id = actor_id
    # disable_auto_set_user: there is no request user in the worker, and the
    # default behaviour would clear created_by.
    work_item.save(disable_auto_set_user=True)

    issue_activity.delay(
        type="issue.activity.updated",
        requested_data=json.dumps({"state_id": str(target_state.id)}),
        actor_id=str(actor_id),
        issue_id=str(work_item.id),
        project_id=str(work_item.project_id),
        current_instance=json.dumps({"state_id": str(previous_state_id) if previous_state_id else None}),
        epoch=int(timezone.now().timestamp()),
        notification=True,
        origin=None,
    )


@shared_task
def process_github_development_events(connection_id, events):
    try:
        connection = GithubRepositoryConnection.objects.filter(pk=connection_id, is_active=True).first()
        if not connection:
            return

        for event in events:
            work_items = resolve_work_items(connection.workspace_id, [tuple(key) for key in event.get("keys", [])])
            links = IssueDevelopmentLink.objects.filter(
                connection_id=connection.id, kind=event["kind"], ref=event["ref"]
            )

            if event["action"] == "delete":
                links.delete(soft=False)
                continue

            if event.get("prune_stale"):
                links.exclude(issue_id__in=[work_item.id for work_item in work_items]).delete(soft=False)

            for work_item in work_items:
                upsert_link(connection, work_item, event)
                if event.get("automation"):
                    apply_state_automation(connection, work_item, event["automation"])
    except Exception as e:
        log_exception(e)
