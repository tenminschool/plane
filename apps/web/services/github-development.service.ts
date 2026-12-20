/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { API_BASE_URL } from "@plane/constants";
import type { TGithubRepositoryConnection, TIssueDevelopmentLink, TProjectGithubAutomation } from "@plane/types";
import { APIService } from "@/services/api.service";

export class GithubDevelopmentService extends APIService {
  constructor() {
    super(API_BASE_URL);
  }

  /** Public URL GitHub should deliver webhooks for this connection to. */
  getWebhookUrl(connectionId: string): string {
    const base = API_BASE_URL || (typeof window !== "undefined" ? window.location.origin : "");
    return `${base.replace(/\/$/, "")}/api/integrations/github/webhook/${connectionId}/`;
  }

  async listRepositories(workspaceSlug: string): Promise<TGithubRepositoryConnection[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/github/repositories/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async connectRepository(workspaceSlug: string, repository: string): Promise<TGithubRepositoryConnection> {
    return this.post(`/api/workspaces/${workspaceSlug}/github/repositories/`, { repository })
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async updateRepository(
    workspaceSlug: string,
    connectionId: string,
    data: Pick<TGithubRepositoryConnection, "is_active">
  ): Promise<TGithubRepositoryConnection> {
    return this.patch(`/api/workspaces/${workspaceSlug}/github/repositories/${connectionId}/`, data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async disconnectRepository(workspaceSlug: string, connectionId: string): Promise<void> {
    return this.delete(`/api/workspaces/${workspaceSlug}/github/repositories/${connectionId}/`)
      .then(() => undefined)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async regenerateSecret(workspaceSlug: string, connectionId: string): Promise<TGithubRepositoryConnection> {
    return this.post(`/api/workspaces/${workspaceSlug}/github/repositories/${connectionId}/regenerate-secret/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async getProjectAutomation(workspaceSlug: string, projectId: string): Promise<TProjectGithubAutomation> {
    return this.get(`/api/workspaces/${workspaceSlug}/projects/${projectId}/github/automation/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async updateProjectAutomation(
    workspaceSlug: string,
    projectId: string,
    data: Partial<Pick<TProjectGithubAutomation, "is_enabled" | "pr_opened_state" | "pr_merged_state">>
  ): Promise<TProjectGithubAutomation> {
    return this.patch(`/api/workspaces/${workspaceSlug}/projects/${projectId}/github/automation/`, data)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }

  async listIssueDevelopmentLinks(
    workspaceSlug: string,
    projectId: string,
    issueId: string
  ): Promise<TIssueDevelopmentLink[]> {
    return this.get(`/api/workspaces/${workspaceSlug}/projects/${projectId}/issues/${issueId}/development/`)
      .then((response) => response?.data)
      .catch((error) => {
        throw error?.response?.data;
      });
  }
}
