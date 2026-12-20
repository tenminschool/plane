/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

const MAX_BRANCH_NAME_LENGTH = 60;

/**
 * Suggest a git branch name for a work item, e.g. `web-123-fix-login-crash`.
 *
 * The work item key always comes first so the webhook links the branch back to
 * the work item. Titles without Latin letters or digits (e.g. Bangla) fall back
 * to the key alone.
 */
export function getWorkItemBranchName(workItemKey: string, title: string | undefined | null): string {
  const key = workItemKey.toLowerCase();
  const slug = (title ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!slug) return key;

  const room = MAX_BRANCH_NAME_LENGTH - key.length - 1;
  if (room <= 0) return key;
  if (slug.length <= room) return `${key}-${slug}`;

  // Cut at a word boundary where possible
  const truncated = slug.slice(0, room);
  const lastDash = truncated.lastIndexOf("-");
  const trimmed = (lastDash > 0 ? truncated.slice(0, lastDash) : truncated).replace(/-+$/g, "");
  return trimmed ? `${key}-${trimmed}` : key;
}
