# Copyright (c) 2023-present Plane Software, Inc. and contributors
# SPDX-License-Identifier: AGPL-3.0-only
# See the LICENSE file for details.

import hashlib
import hmac

import pytest

from plane.utils.github_development import (
    AUTOMATION_PR_MERGED,
    AUTOMATION_PR_OPENED,
    build_development_events,
    extract_work_item_keys,
    parse_repository_full_name,
    verify_github_signature,
)

REPO = {"full_name": "tenminschool/plane", "html_url": "https://github.com/tenminschool/plane"}
SENDER = {"login": "octocat", "avatar_url": "https://avatars.example/octocat"}


def _pr_payload(action, **pr):
    base = {
        "number": 42,
        "title": "WEB-12 add development panel",
        "html_url": "https://github.com/tenminschool/plane/pull/42",
        "state": "open",
        "draft": False,
        "merged": False,
        "user": SENDER,
        "head": {"ref": "feat/api-7-webhook"},
        "base": {"ref": "preview"},
        "updated_at": "2026-12-20T10:00:00Z",
    }
    base.update(pr)
    return {"action": action, "pull_request": base, "repository": REPO, "sender": SENDER}


@pytest.mark.unit
class TestExtractWorkItemKeys:
    def test_finds_keys_case_insensitively_in_order(self):
        assert extract_work_item_keys("feat/web-123-sidebar") == [("WEB", 123)]
        assert extract_work_item_keys("Fix WEB-1 and api-22") == [("WEB", 1), ("API", 22)]

    def test_deduplicates_across_texts(self):
        assert extract_work_item_keys("WEB-1 title", "web-1-branch") == [("WEB", 1)]

    def test_ignores_non_keys(self):
        assert extract_work_item_keys("bump 1-2", "v2-3x", "", None) == []
        # identifier longer than 12 characters is not a Plane key
        assert extract_work_item_keys("ABCDEFGHIJKLM-1") == []

    def test_does_not_match_inside_words(self):
        assert extract_work_item_keys("xWEB-1") == [("XWEB", 1)]
        assert extract_work_item_keys("WEB-12345678901") == []


@pytest.mark.unit
class TestParseRepositoryFullName:
    @pytest.mark.parametrize(
        "value",
        [
            "tenminschool/plane",
            "https://github.com/tenminschool/plane",
            "https://github.com/tenminschool/plane.git",
            "git@github.com:tenminschool/plane.git",
            "github.com/tenminschool/plane/pulls",
        ],
    )
    def test_accepts_common_formats(self, value):
        assert parse_repository_full_name(value) == ("tenminschool", "plane")

    @pytest.mark.parametrize("value", ["", "plane", "https://gitlab.com/a", "bad owner/repo", "-owner/repo"])
    def test_rejects_invalid_values(self, value):
        assert parse_repository_full_name(value) is None


@pytest.mark.unit
class TestVerifyGithubSignature:
    def test_valid_and_invalid_signatures(self):
        body = b'{"zen":"hi"}'
        signature = "sha256=" + hmac.new(b"secret", body, hashlib.sha256).hexdigest()
        assert verify_github_signature("secret", body, signature) is True
        assert verify_github_signature("other", body, signature) is False
        assert verify_github_signature("secret", body, None) is False
        assert verify_github_signature("secret", body, "sha1=abc") is False


@pytest.mark.unit
class TestBuildDevelopmentEvents:
    def test_branch_create_and_delete(self):
        payload = {"ref": "web-5-login", "ref_type": "branch", "repository": REPO, "sender": SENDER}
        [created] = build_development_events("create", payload)
        assert created["kind"] == "branch"
        assert created["action"] == "upsert"
        assert created["keys"] == [("WEB", 5)]
        assert created["url"] == "https://github.com/tenminschool/plane/tree/web-5-login"

        [deleted] = build_development_events("delete", payload)
        assert deleted["action"] == "delete"

    def test_tag_events_are_ignored(self):
        assert build_development_events("create", {"ref": "v1.0", "ref_type": "tag", "repository": REPO}) == []
        assert build_development_events("push", {"ref": "refs/tags/v1.0", "repository": REPO}) == []

    def test_push_collects_distinct_commits(self):
        payload = {
            "ref": "refs/heads/main",
            "created": False,
            "deleted": False,
            "repository": REPO,
            "sender": SENDER,
            "commits": [
                {
                    "id": "abc1234def",
                    "message": "WEB-9 fix crash\n\nlong body",
                    "url": "https://github.com/tenminschool/plane/commit/abc1234def",
                    "author": {"username": "octocat"},
                    "timestamp": "2026-12-20T10:00:00Z",
                    "distinct": True,
                },
                {"id": "dup", "message": "WEB-9 again", "distinct": False},
            ],
        }
        [commit] = build_development_events("push", payload)
        assert commit["kind"] == "commit"
        assert commit["title"] == "WEB-9 fix crash"
        assert commit["keys"] == [("WEB", 9)]
        assert commit["metadata"] == {"branch": "main", "short_sha": "abc1234"}

    def test_push_creating_branch_also_links_branch(self):
        payload = {"ref": "refs/heads/web-3", "created": True, "deleted": False, "repository": REPO, "commits": []}
        [branch] = build_development_events("push", payload)
        assert branch["kind"] == "branch"
        assert branch["keys"] == [("WEB", 3)]

    def test_pull_request_opened_uses_title_and_head_branch(self):
        [pr] = build_development_events("pull_request", _pr_payload("opened"))
        assert pr["kind"] == "pull_request"
        assert pr["ref"] == "42"
        assert pr["status"] == "open"
        assert pr["keys"] == [("WEB", 12), ("API", 7)]
        assert pr["automation"] == AUTOMATION_PR_OPENED
        assert pr["prune_stale"] is True

    def test_draft_pull_request_does_not_trigger_opened_automation(self):
        [pr] = build_development_events("pull_request", _pr_payload("opened", draft=True))
        assert pr["status"] == "draft"
        assert pr["automation"] is None

    def test_merged_and_closed_pull_requests(self):
        [merged] = build_development_events(
            "pull_request", _pr_payload("closed", state="closed", merged=True, merged_at="2026-12-20T11:00:00Z")
        )
        assert merged["status"] == "merged"
        assert merged["automation"] == AUTOMATION_PR_MERGED

        [closed] = build_development_events("pull_request", _pr_payload("closed", state="closed"))
        assert closed["status"] == "closed"
        assert closed["automation"] is None

    def test_unsupported_pull_request_actions_are_ignored(self):
        assert build_development_events("pull_request", _pr_payload("labeled")) == []
