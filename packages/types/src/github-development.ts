/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export type TGithubRepositoryConnection = {
  id: string;
  owner: string;
  name: string;
  full_name: string;
  url: string;
  webhook_secret: string;
  is_active: boolean;
  last_delivery_at: string | null;
  links_count?: number;
  created_at: string;
  created_by: string | null;
};

export type TProjectGithubAutomation = {
  id: string | null;
  project: string;
  is_enabled: boolean;
  pr_opened_state: string | null;
  pr_merged_state: string | null;
};

export type TIssueDevelopmentLinkKind = "branch" | "commit" | "pull_request";

export type TIssueDevelopmentLinkStatus = "open" | "draft" | "merged" | "closed" | "";

export type TIssueDevelopmentLink = {
  id: string;
  kind: TIssueDevelopmentLinkKind;
  ref: string;
  title: string;
  url: string;
  status: TIssueDevelopmentLinkStatus;
  author_login: string;
  author_avatar_url: string;
  metadata: {
    branch?: string;
    short_sha?: string;
    number?: number;
    head_branch?: string;
    base_branch?: string;
  };
  event_at: string | null;
  repository: string;
};
