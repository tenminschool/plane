/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import useSWR from "swr";
import { GitPullRequest } from "lucide-react";
// plane imports
import { EIconSize } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import { StateGroupIcon } from "@plane/propel/icons";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import type { TProjectGithubAutomation } from "@plane/types";
import { CustomSearchSelect, Loader, ToggleSwitch } from "@plane/ui";
// components
import { SettingsControlItem } from "@/components/settings/control-item";
// hooks
import { useProjectState } from "@/hooks/store/use-project-state";
// services
import { GithubDevelopmentService } from "@/services/github-development.service";

const githubDevelopmentService = new GithubDevelopmentService();

const PROJECT_GITHUB_AUTOMATION = (projectId: string) => `PROJECT_GITHUB_AUTOMATION_${projectId}`;

type Props = {
  workspaceSlug: string;
  projectId: string;
  isAdmin: boolean;
};

export const GithubPullRequestAutomation = observer(function GithubPullRequestAutomation(props: Props) {
  const { workspaceSlug, projectId, isAdmin } = props;
  const { t } = useTranslation();
  const { getProjectStates } = useProjectState();

  const { data: automation, mutate } = useSWR(PROJECT_GITHUB_AUTOMATION(projectId), () =>
    githubDevelopmentService.getProjectAutomation(workspaceSlug, projectId)
  );

  const states = getProjectStates(projectId) ?? [];

  const stateOptions = [
    {
      value: null,
      query: t("github_development.automation.no_change"),
      content: <span className="text-secondary">{t("github_development.automation.no_change")}</span>,
    },
    ...states.map((state) => ({
      value: state.id,
      query: state.name,
      content: (
        <div className="flex items-center gap-2">
          <StateGroupIcon stateGroup={state.group} color={state.color} size={EIconSize.LG} />
          {state.name}
        </div>
      ),
    })),
  ];

  const handleUpdate = async (
    data: Partial<Pick<TProjectGithubAutomation, "is_enabled" | "pr_opened_state" | "pr_merged_state">>
  ) => {
    if (!automation) return;
    const previous = automation;
    await mutate({ ...automation, ...data }, { revalidate: false });
    try {
      const updated = await githubDevelopmentService.updateProjectAutomation(workspaceSlug, projectId, data);
      await mutate(updated, { revalidate: false });
    } catch {
      await mutate(previous, { revalidate: false });
      setToast({ type: TOAST_TYPE.ERROR, title: t("github_development.settings.error") });
    }
  };

  const renderStateLabel = (stateId: string | null) => {
    const state = states.find((item) => item.id === stateId);
    if (!state) return <span className="text-secondary">{t("github_development.automation.no_change")}</span>;
    return (
      <div className="flex items-center gap-2">
        <StateGroupIcon stateGroup={state.group} color={state.color} size={EIconSize.LG} />
        {state.name}
      </div>
    );
  };

  const rows: { key: "pr_opened_state" | "pr_merged_state"; label: string }[] = [
    { key: "pr_opened_state", label: t("github_development.automation.pr_opened") },
    { key: "pr_merged_state", label: t("github_development.automation.pr_merged") },
  ];

  return (
    <div className="flex flex-col gap-4 py-2">
      <div className="flex items-center gap-3">
        <div className="grid size-10 shrink-0 place-items-center rounded-sm bg-layer-2">
          <GitPullRequest className="size-4 shrink-0 text-tertiary" />
        </div>
        <SettingsControlItem
          title={t("github_development.automation.title")}
          description={t("github_development.automation.description")}
          control={
            <ToggleSwitch
              value={!!automation?.is_enabled}
              onChange={() => void handleUpdate({ is_enabled: !automation?.is_enabled })}
              size="sm"
              disabled={!isAdmin || !automation}
            />
          }
        />
      </div>

      {!automation ? (
        <Loader className="ml-13">
          <Loader.Item height="50px" />
        </Loader>
      ) : (
        automation.is_enabled && (
          <div className="ml-13 flex flex-col gap-2">
            <div className="flex flex-col rounded-sm border border-subtle bg-surface-2">
              {rows.map((row) => (
                <div key={row.key} className="flex w-full items-center justify-between gap-2 px-5 py-4">
                  <div className="w-1/2 text-13 font-medium">{row.label}</div>
                  <div className="w-1/2">
                    <CustomSearchSelect
                      value={automation[row.key]}
                      label={renderStateLabel(automation[row.key])}
                      onChange={(val: string | null) => void handleUpdate({ [row.key]: val })}
                      options={stateOptions}
                      disabled={!isAdmin}
                      input
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className="text-caption-sm-regular text-tertiary">{t("github_development.automation.note")}</p>
          </div>
        )
      )}
    </div>
  );
});
