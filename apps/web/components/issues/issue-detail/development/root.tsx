/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { observer } from "mobx-react";
import useSWR from "swr";
// plane imports
import { Popover, PopoverBody, PopoverContent, PopoverTrigger } from "@makeplane/propel/components/popover";
import {
  AddOutline,
  CopyOutline,
  DraftPrOutline,
  GitBranchOutline,
  GitCommitOutline,
  GitMergeOutline,
  GitPullRequestOutline,
} from "@makeplane/propel/icons";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import type { TIssueDevelopmentLink, TIssueDevelopmentLinkKind, TIssueDevelopmentLinkStatus } from "@plane/types";
import { calculateTimeAgo, cn, copyTextToClipboard } from "@plane/utils";
// hooks
import { useIssueDetail } from "@/hooks/store/use-issue-detail";
import { useProject } from "@/hooks/store/use-project";
// services
import { GithubDevelopmentService } from "@/services/github-development.service";
// local imports
import { getWorkItemBranchName } from "./branch-name";

const githubDevelopmentService = new GithubDevelopmentService();

export const ISSUE_DEVELOPMENT_LINKS = (issueId: string) => `ISSUE_DEVELOPMENT_LINKS_${issueId}`;

type TIconComponent = React.FC<{ className?: string }>;

const KIND_ORDER: TIssueDevelopmentLinkKind[] = ["branch", "commit", "pull_request"];

const KIND_ICON: Record<TIssueDevelopmentLinkKind, TIconComponent> = {
  branch: GitBranchOutline,
  commit: GitCommitOutline,
  pull_request: GitPullRequestOutline,
};

const KIND_COUNT_KEY = {
  branch: "github_development.branch_count",
  commit: "github_development.commit_count",
  pull_request: "github_development.pull_request_count",
} as const;

const KIND_HEADING_KEY = {
  branch: "github_development.branches",
  commit: "github_development.commits",
  pull_request: "github_development.pull_requests",
} as const;

type TPullRequestStatus = Exclude<TIssueDevelopmentLinkStatus, "">;

const STATUS_STYLES: Record<TPullRequestStatus, string> = {
  open: "bg-success-subtle text-success-primary",
  draft: "bg-layer-3 text-secondary",
  merged: "bg-[#8250df]/10 text-[#8250df]",
  closed: "bg-danger-subtle text-danger-primary",
};

const PR_STATUS_ICON: Record<TPullRequestStatus, TIconComponent> = {
  open: GitPullRequestOutline,
  draft: DraftPrOutline,
  merged: GitMergeOutline,
  closed: GitPullRequestOutline,
};

// Like Jira, an open PR is the most relevant one to surface, then merged.
const PR_STATUS_PRIORITY: TIssueDevelopmentLinkStatus[] = ["open", "draft", "merged", "closed"];

const ROW_BUTTON_CLASS =
  "flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-body-xs-regular hover:bg-layer-transparent-hover";

function StatusBadge({ status }: { status: TIssueDevelopmentLinkStatus }) {
  const { t } = useTranslation();
  if (!status) return null;
  return (
    <span className={cn("shrink-0 rounded-sm px-1.5 py-0.5 text-caption-sm-regular uppercase", STATUS_STYLES[status])}>
      {t(`github_development.status.${status}`)}
    </span>
  );
}

function getSecondaryText(link: TIssueDevelopmentLink) {
  const parts = [link.repository];
  if (link.kind === "commit" && link.metadata.short_sha) parts.push(link.metadata.short_sha);
  if (link.kind === "pull_request") parts.push(`#${link.ref}`);
  if (link.author_login) parts.push(link.author_login);
  if (link.event_at) parts.push(calculateTimeAgo(link.event_at));
  return parts.join(" · ");
}

function DevelopmentLinkItem({ link }: { link: TIssueDevelopmentLink }) {
  const Icon = link.kind === "pull_request" && link.status ? PR_STATUS_ICON[link.status] : KIND_ICON[link.kind];

  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      className="flex items-start gap-2 rounded-md px-2 py-1.5 hover:bg-layer-transparent-hover"
    >
      <Icon className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-body-xs-medium text-primary">{link.title || link.ref}</div>
        <div className="truncate text-caption-sm-regular text-tertiary">{getSecondaryText(link)}</div>
      </div>
      {link.kind === "pull_request" && <StatusBadge status={link.status} />}
    </a>
  );
}

function DevelopmentKindSummary({ kind, links }: { kind: TIssueDevelopmentLinkKind; links: TIssueDevelopmentLink[] }) {
  const { t } = useTranslation();
  const Icon = KIND_ICON[kind];
  const summaryStatus =
    kind === "pull_request"
      ? PR_STATUS_PRIORITY.find((status) => links.some((link) => link.status === status))
      : undefined;

  return (
    <Popover>
      <PopoverTrigger render={<button type="button" className={cn(ROW_BUTTON_CLASS, "text-primary")} />}>
        <Icon className="size-4 shrink-0 text-tertiary" />
        <span className="grow truncate">{t(KIND_COUNT_KEY[kind], { count: links.length })}</span>
        {summaryStatus && <StatusBadge status={summaryStatus} />}
      </PopoverTrigger>
      <PopoverContent variant="rich" side="bottom" align="start">
        <div className="w-80 max-w-full">
          <PopoverBody>
            <div className="px-2 py-1 text-caption-md-medium text-tertiary">{t(KIND_HEADING_KEY[kind])}</div>
            <div className="max-h-72 overflow-y-auto">
              {links.map((link) => (
                <DevelopmentLinkItem key={link.id} link={link} />
              ))}
            </div>
          </PopoverBody>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function CopyRow({ label, value }: { label: string; value: string }) {
  const { t } = useTranslation();

  const handleCopy = () => {
    copyTextToClipboard(value)
      .then(() => setToast({ type: "success", title: t("github_development.settings.copied") }))
      .catch(() => setToast({ type: "error", title: t("github_development.settings.error") }));
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption-md-medium text-tertiary">{label}</span>
      <button
        type="button"
        onClick={handleCopy}
        className="group flex w-full items-center gap-2 rounded-md border border-subtle bg-layer-1 px-2 py-1.5 text-left hover:bg-layer-1-hover"
        aria-label={`${t("github_development.settings.copy")}: ${value}`}
      >
        <code className="min-w-0 flex-1 truncate text-body-xs-regular text-primary">{value}</code>
        <CopyOutline className="size-3.5 shrink-0 text-tertiary group-hover:text-primary" />
      </button>
    </div>
  );
}

function CreateBranchButton({ branchName }: { branchName: string }) {
  const { t } = useTranslation();

  return (
    <Popover>
      <PopoverTrigger
        render={<button type="button" className={cn(ROW_BUTTON_CLASS, "text-tertiary hover:text-primary")} />}
      >
        <AddOutline className="size-4 shrink-0" />
        <span className="grow truncate">{t("github_development.create_branch.label")}</span>
      </PopoverTrigger>
      <PopoverContent variant="rich" side="bottom" align="start">
        <div className="w-80 max-w-full">
          <PopoverBody>
            <div className="flex flex-col gap-3">
              <CopyRow label={t("github_development.create_branch.branch_name")} value={branchName} />
              <CopyRow
                label={t("github_development.create_branch.git_command")}
                value={`git checkout -b ${branchName}`}
              />
              <p className="text-caption-sm-regular text-tertiary">{t("github_development.create_branch.hint")}</p>
            </div>
          </PopoverBody>
        </div>
      </PopoverContent>
    </Popover>
  );
}

type Props = {
  workspaceSlug: string;
  projectId: string;
  issueId: string;
};

/** Branches, commits and pull requests linked from GitHub, plus a "Create branch" helper. */
export const IssueDevelopmentProperty = observer(function IssueDevelopmentProperty(props: Props) {
  const { workspaceSlug, projectId, issueId } = props;
  const {
    issue: { getIssueById },
  } = useIssueDetail();
  const { getProjectById } = useProject();

  const { data: links } = useSWR(
    workspaceSlug && projectId && issueId ? ISSUE_DEVELOPMENT_LINKS(issueId) : null,
    () => githubDevelopmentService.listIssueDevelopmentLinks(workspaceSlug, projectId, issueId),
    { revalidateOnFocus: true, shouldRetryOnError: false }
  );

  const issue = getIssueById(issueId);
  const projectIdentifier = getProjectById(projectId)?.identifier;
  const workItemKey = projectIdentifier && issue ? `${projectIdentifier}-${issue.sequence_id}` : "";
  const branchName = workItemKey ? getWorkItemBranchName(workItemKey, issue?.name) : "";

  const grouped = KIND_ORDER.map((kind) => ({
    kind,
    links: (links ?? []).filter((link) => link.kind === kind),
  })).filter((group) => group.links.length > 0);

  return (
    <div className="flex flex-col gap-0.5">
      {grouped.map((group) => (
        <DevelopmentKindSummary key={group.kind} kind={group.kind} links={group.links} />
      ))}
      {branchName && <CreateBranchButton branchName={branchName} />}
    </div>
  );
});
