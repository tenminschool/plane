# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

"""
Pure helpers for the GitHub "Development" integration.

GitHub webhook payloads are turned into a compact list of "development events"
that the celery task persists. Keeping this free of database access makes it easy
to unit test and keeps large webhook payloads out of the task queue.
"""

# Python imports
import hashlib
import hmac
import re

SUPPORTED_GITHUB_EVENTS = {"create", "delete", "push", "pull_request"}

# Work item keys look like ``WEB-123``. Project identifiers are up to 12 chars.
WORK_ITEM_KEY_RE = re.compile(r"(?<![A-Za-z0-9])([A-Za-z][A-Za-z0-9]{0,11})-(\d{1,9})(?![A-Za-z0-9])")

# Guard against payloads that mention an unreasonable number of keys
MAX_KEYS_PER_TEXT = 25

PR_ACTIONS_TO_SYNC = {
    "opened",
    "edited",
    "reopened",
    "closed",
    "synchronize",
    "ready_for_review",
    "converted_to_draft",
}

AUTOMATION_PR_OPENED = "pr_opened"
AUTOMATION_PR_MERGED = "pr_merged"


def verify_github_signature(secret, body, signature_header):
    """Validate the ``X-Hub-Signature-256`` header against the raw request body."""
    if not secret or not signature_header or not signature_header.startswith("sha256="):
        return False
    expected = "sha256=" + hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature_header)


def extract_work_item_keys(*texts):
    """Return unique ``(IDENTIFIER, sequence_id)`` pairs found in the given texts, in order."""
    keys = []
    seen = set()
    for text in texts:
        if not text:
            continue
        for match in WORK_ITEM_KEY_RE.finditer(text):
            key = (match.group(1).upper(), int(match.group(2)))
            if key in seen:
                continue
            seen.add(key)
            keys.append(key)
            if len(keys) >= MAX_KEYS_PER_TEXT:
                return keys
    return keys


def parse_repository_full_name(value):
    """
    Accept ``owner/name``, ``https://github.com/owner/name(.git)`` or
    ``git@github.com:owner/name.git`` and return ``(owner, name)`` or ``None``.
    """
    if not value:
        return None
    value = value.strip()
    value = re.sub(r"^(https?://)?(www\.)?github\.com/", "", value, flags=re.IGNORECASE)
    value = re.sub(r"^git@github\.com:", "", value, flags=re.IGNORECASE)
    value = value.strip("/")
    if value.lower().endswith(".git"):
        value = value[:-4]
    parts = value.split("/")
    if len(parts) < 2:
        return None
    owner, name = parts[0], parts[1]
    if not re.fullmatch(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})", owner):
        return None
    if not re.fullmatch(r"[A-Za-z0-9._-]{1,100}", name):
        return None
    return owner, name


def _branch_from_ref(ref):
    if ref and ref.startswith("refs/heads/"):
        return ref[len("refs/heads/") :]
    return None


def _sender(payload):
    sender = payload.get("sender") or {}
    return sender.get("login") or "", sender.get("avatar_url") or ""


def _branch_event(repo_url, branch, payload, action, event_at=None):
    login, avatar = _sender(payload)
    return {
        "kind": "branch",
        "action": action,
        "ref": branch,
        "title": branch,
        "url": f"{repo_url}/tree/{branch}",
        "status": "",
        "author_login": login,
        "author_avatar_url": avatar,
        "event_at": event_at,
        "keys": extract_work_item_keys(branch),
        "metadata": {},
        "automation": None,
    }


def _pull_request_status(pr):
    if pr.get("merged") or pr.get("merged_at"):
        return "merged"
    if pr.get("state") == "closed":
        return "closed"
    if pr.get("draft"):
        return "draft"
    return "open"


def _pull_request_automation(action, pr):
    if action == "closed" and (pr.get("merged") or pr.get("merged_at")):
        return AUTOMATION_PR_MERGED
    if action in {"opened", "reopened", "ready_for_review"} and not pr.get("draft"):
        return AUTOMATION_PR_OPENED
    return None


def build_development_events(event, payload):
    """
    Convert a GitHub webhook payload into a list of development events.

    Each event is a dict with ``kind``, ``action`` (``upsert`` / ``delete``), ``ref``,
    display fields, the work item ``keys`` it references and an optional
    ``automation`` trigger.
    """
    repository = payload.get("repository") or {}
    repo_url = (repository.get("html_url") or "").rstrip("/")
    events = []

    if event in {"create", "delete"}:
        if payload.get("ref_type") != "branch" or not payload.get("ref"):
            return []
        branch = payload["ref"]
        events.append(_branch_event(repo_url, branch, payload, "upsert" if event == "create" else "delete"))
        return events

    if event == "push":
        branch = _branch_from_ref(payload.get("ref"))
        if branch is None:
            # tag pushes are ignored
            return []
        head_commit = payload.get("head_commit") or {}
        if payload.get("deleted"):
            events.append(_branch_event(repo_url, branch, payload, "delete"))
            return events
        if payload.get("created"):
            events.append(_branch_event(repo_url, branch, payload, "upsert", head_commit.get("timestamp")))

        for commit in payload.get("commits") or []:
            if not commit.get("distinct", True):
                continue
            sha = commit.get("id") or ""
            message = commit.get("message") or ""
            if not sha:
                continue
            author = commit.get("author") or {}
            events.append(
                {
                    "kind": "commit",
                    "action": "upsert",
                    "ref": sha,
                    "title": message.splitlines()[0][:500] if message else sha[:7],
                    "url": commit.get("url") or f"{repo_url}/commit/{sha}",
                    "status": "",
                    "author_login": author.get("username") or author.get("name") or "",
                    "author_avatar_url": "",
                    "event_at": commit.get("timestamp"),
                    "keys": extract_work_item_keys(message),
                    "metadata": {"branch": branch, "short_sha": sha[:7]},
                    "automation": None,
                }
            )
        return events

    if event == "pull_request":
        action = payload.get("action")
        pr = payload.get("pull_request") or {}
        if action not in PR_ACTIONS_TO_SYNC or not pr.get("number"):
            return []
        user = pr.get("user") or {}
        head = pr.get("head") or {}
        base = pr.get("base") or {}
        events.append(
            {
                "kind": "pull_request",
                "action": "upsert",
                "ref": str(pr["number"]),
                "title": (pr.get("title") or "")[:1000],
                "url": pr.get("html_url") or f"{repo_url}/pull/{pr['number']}",
                "status": _pull_request_status(pr),
                "author_login": user.get("login") or "",
                "author_avatar_url": user.get("avatar_url") or "",
                "event_at": pr.get("merged_at") or pr.get("closed_at") or pr.get("updated_at") or pr.get("created_at"),
                "keys": extract_work_item_keys(pr.get("title"), head.get("ref")),
                "metadata": {
                    "number": pr["number"],
                    "head_branch": head.get("ref") or "",
                    "base_branch": base.get("ref") or "",
                },
                # PR titles can be edited: links to work items no longer referenced are pruned
                "prune_stale": True,
                "automation": _pull_request_automation(action, pr),
            }
        )
        return events

    return []
