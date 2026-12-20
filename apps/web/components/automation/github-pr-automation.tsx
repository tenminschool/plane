/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import useSWR from "swr";
// plane imports
import { Icon } from "@makeplane/propel/components/icon";
import { Switch } from "@makeplane/propel/components/switch";
import { GitPullRequestOutline } from "@makeplane/propel/icons";
import { StateGroupIcon } from "@plane/blocks/icons";
import { Select } from "@plane/blocks/select";
import { Loader } from "@plane/blocks/skeleton";
import { setToast } from "@plane/blocks/toast";
import { EIconSize } from "@plane/constants";
import { useTranslation } from "@plane/i18n";
import type { IState, TProjectGithubAutomation } from "@plane/types";
import { cn } from "@plane/utils";
// components
import { SettingsBoxedControlItem } from "@/components/settings/boxed-control-item";
// hooks
import { useProjectState } from "@/hooks/store/use-project-state";
// services
import { GithubDevelopmentService } from "@/services/github-development.service";
// local imports
import { AutomationPanel, AutomationPanelRow } from "./automation-panel";

const githubDevelopmentService = new GithubDevelopmentService();

const PROJECT_GITHUB_AUTOMATION = (projectId: string) => `PROJECT_GITHUB_AUTOMATION_${projectId}`;

// Sentinel option id for "leave the state unchanged"
const NO_CHANGE = "no-change";

type TStateOption = { id: string; label: string; state: IState | null };

type TAutomationStateKey = "pr_opened_state" | "pr_merged_state";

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

  const stateOptions: TStateOption[] = [
    { id: NO_CHANGE, label: t("github_development.automation.no_change"), state: null },
    ...(getProjectStates(projectId) ?? []).map((state) => ({ id: state.id, label: state.name, state })),
  ];

  const handleUpdate = async (data: Partial<Pick<TProjectGithubAutomation, "is_enabled" | TAutomationStateKey>>) => {
    if (!automation) return;
    const previous = automation;
    await mutate({ ...automation, ...data }, { revalidate: false });
    try {
      const updated = await githubDevelopmentService.updateProjectAutomation(workspaceSlug, projectId, data);
      await mutate(updated, { revalidate: false });
    } catch {
      await mutate(previous, { revalidate: false });
      setToast({ type: "error", title: t("github_development.settings.error") });
    }
  };

  const rows: { key: TAutomationStateKey; label: string }[] = [
    { key: "pr_opened_state", label: t("github_development.automation.pr_opened") },
    { key: "pr_merged_state", label: t("github_development.automation.pr_merged") },
  ];

  const isEnabled = !!automation?.is_enabled;

  return (
    <div>
      <SettingsBoxedControlItem
        icon={<Icon icon={GitPullRequestOutline} />}
        title={t("github_development.automation.title")}
        description={t("github_development.automation.description")}
        className={cn({ "rounded-b-none": isEnabled })}
        control={
          <Switch
            size="md"
            checked={isEnabled}
            onCheckedChange={() => void handleUpdate({ is_enabled: !isEnabled })}
            disabled={!isAdmin || !automation}
            aria-label={t("github_development.automation.title")}
          />
        }
      />
      {automation ? (
        <AutomationPanel isOpen={isEnabled}>
          {rows.map((row) => {
            const selected = stateOptions.find((option) => option.id === (automation[row.key] ?? NO_CHANGE)) ?? null;
            return (
              <AutomationPanelRow key={row.key} label={row.label}>
                <Select<TStateOption>
                  getValues={() => stateOptions}
                  value={selected}
                  onChange={(id) => void handleUpdate({ [row.key]: id === NO_CHANGE ? null : id })}
                  getOptionValue={(option) => option.id}
                  getOptionLabel={(option) => option.label}
                  getOptionIcon={(option) =>
                    option.state ? (
                      <StateGroupIcon stateGroup={option.state.group} color={option.state.color} size={EIconSize.LG} />
                    ) : null
                  }
                  pinSelected={false}
                  disabled={!isAdmin}
                >
                  <Select.Trigger variant="select-md" disabled={!isAdmin}>
                    {selected?.state && (
                      <StateGroupIcon
                        stateGroup={selected.state.group}
                        color={selected.state.color}
                        size={EIconSize.LG}
                      />
                    )}
                    <span className={cn("grow truncate", { "text-secondary": !selected?.state })}>
                      {selected?.label}
                    </span>
                  </Select.Trigger>
                </Select>
              </AutomationPanelRow>
            );
          })}
          <p className="text-caption-sm-regular text-tertiary">{t("github_development.automation.note")}</p>
        </AutomationPanel>
      ) : (
        <Loader className="mt-2">
          <Loader.Item height="50px" />
        </Loader>
      )}
    </div>
  );
});
