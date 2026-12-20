/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import useSWR from "swr";
import { Copy, ExternalLink, Eye, EyeOff, RefreshCw, Trash2 } from "lucide-react";
// plane imports
import { useTranslation } from "@plane/i18n";
import { Button } from "@plane/propel/button";
import { TOAST_TYPE, setToast } from "@plane/propel/toast";
import { Tooltip } from "@plane/propel/tooltip";
import type { TGithubRepositoryConnection } from "@plane/types";
import { AlertModalCore, Input, Loader, ToggleSwitch } from "@plane/ui";
import { calculateTimeAgo, copyTextToClipboard } from "@plane/utils";
// components
import { SettingsHeading } from "@/components/settings/heading";
// services
import { GithubDevelopmentService } from "@/services/github-development.service";

const githubDevelopmentService = new GithubDevelopmentService();

const GITHUB_REPOSITORY_CONNECTIONS = (workspaceSlug: string) => `GITHUB_REPOSITORY_CONNECTIONS_${workspaceSlug}`;

type TConfirmAction = { type: "disconnect" | "regenerate"; connection: TGithubRepositoryConnection } | null;

function CopyField({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);

  const handleCopy = async () => {
    await copyTextToClipboard(value);
    setToast({ type: TOAST_TYPE.SUCCESS, title: t("github_development.settings.copied") });
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption-md-medium text-tertiary">{label}</span>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md border border-subtle-1 bg-layer-1 px-2 py-1 text-body-xs-regular text-secondary">
          {secret && !revealed ? "•".repeat(24) : value}
        </code>
        {secret && (
          <Tooltip
            tooltipContent={t(revealed ? "github_development.settings.hide" : "github_development.settings.show")}
          >
            <Button
              variant="ghost"
              size="lg"
              onClick={() => setRevealed((current) => !current)}
              aria-label={t(revealed ? "github_development.settings.hide" : "github_development.settings.show")}
            >
              {revealed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </Button>
          </Tooltip>
        )}
        <Tooltip tooltipContent={t("github_development.settings.copy")}>
          <Button
            variant="ghost"
            size="lg"
            onClick={() => void handleCopy()}
            aria-label={t("github_development.settings.copy")}
          >
            <Copy className="size-3.5" />
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

type RepositoryCardProps = {
  connection: TGithubRepositoryConnection;
  onToggle: (connection: TGithubRepositoryConnection) => void;
  onConfirm: (action: TConfirmAction) => void;
};

function RepositoryCard({ connection, onToggle, onConfirm }: RepositoryCardProps) {
  const { t } = useTranslation();

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-subtle-1 bg-surface-1 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <a
            href={connection.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 truncate text-body-sm-medium text-primary hover:underline"
          >
            {connection.owner}/{connection.name}
            <ExternalLink className="size-3 shrink-0 text-tertiary" />
          </a>
          <span className="text-caption-sm-regular text-tertiary">
            {connection.last_delivery_at
              ? t("github_development.settings.last_delivery", { time: calculateTimeAgo(connection.last_delivery_at) })
              : t("github_development.settings.no_delivery")}
            {" · "}
            {t("github_development.settings.linked_count", { count: connection.links_count ?? 0 })}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Tooltip tooltipContent={t("github_development.settings.active")}>
            <div>
              <ToggleSwitch value={connection.is_active} onChange={() => onToggle(connection)} size="sm" />
            </div>
          </Tooltip>
          <Tooltip tooltipContent={t("github_development.settings.regenerate_secret")}>
            <Button
              variant="ghost"
              size="lg"
              onClick={() => onConfirm({ type: "regenerate", connection })}
              aria-label={t("github_development.settings.regenerate_secret")}
            >
              <RefreshCw className="size-3.5" />
            </Button>
          </Tooltip>
          <Tooltip tooltipContent={t("github_development.settings.disconnect")}>
            <Button
              variant="ghost"
              size="lg"
              onClick={() => onConfirm({ type: "disconnect", connection })}
              aria-label={t("github_development.settings.disconnect")}
            >
              <Trash2 className="size-3.5 text-danger-primary" />
            </Button>
          </Tooltip>
        </div>
      </div>
      <CopyField
        label={t("github_development.settings.payload_url")}
        value={githubDevelopmentService.getWebhookUrl(connection.id)}
      />
      <CopyField label={t("github_development.settings.secret")} value={connection.webhook_secret} secret />
      <p className="text-caption-sm-regular text-tertiary">{t("github_development.settings.setup_hint")}</p>
    </div>
  );
}

type Props = {
  workspaceSlug: string;
};

export function GithubDevelopmentRepositories({ workspaceSlug }: Props) {
  const { t } = useTranslation();
  const [repository, setRepository] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const [confirmAction, setConfirmAction] = useState<TConfirmAction>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  const { data: connections, mutate } = useSWR(
    workspaceSlug ? GITHUB_REPOSITORY_CONNECTIONS(workspaceSlug) : null,
    () => githubDevelopmentService.listRepositories(workspaceSlug)
  );

  const showError = (error: unknown) => {
    const message = (error as { error?: string } | undefined)?.error;
    setToast({ type: TOAST_TYPE.ERROR, title: message ?? t("github_development.settings.error") });
  };

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!repository.trim()) return;
    setIsConnecting(true);
    try {
      const connection = await githubDevelopmentService.connectRepository(workspaceSlug, repository.trim());
      await mutate((current) => [connection, ...(current ?? [])], { revalidate: false });
      setRepository("");
      setToast({
        type: TOAST_TYPE.SUCCESS,
        title: t("github_development.settings.connect_success", {
          repository: `${connection.owner}/${connection.name}`,
        }),
      });
    } catch (error) {
      showError(error);
    } finally {
      setIsConnecting(false);
    }
  };

  const handleToggle = async (connection: TGithubRepositoryConnection) => {
    try {
      const updated = await githubDevelopmentService.updateRepository(workspaceSlug, connection.id, {
        is_active: !connection.is_active,
      });
      await mutate((current) => current?.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)), {
        revalidate: false,
      });
    } catch (error) {
      showError(error);
    }
  };

  const handleConfirm = async () => {
    if (!confirmAction) return;
    const { type, connection } = confirmAction;
    setIsConfirming(true);
    try {
      if (type === "disconnect") {
        await githubDevelopmentService.disconnectRepository(workspaceSlug, connection.id);
        await mutate((current) => current?.filter((item) => item.id !== connection.id), { revalidate: false });
      } else {
        const updated = await githubDevelopmentService.regenerateSecret(workspaceSlug, connection.id);
        await mutate((current) => current?.map((item) => (item.id === updated.id ? { ...item, ...updated } : item)), {
          revalidate: false,
        });
      }
      setConfirmAction(null);
    } catch (error) {
      showError(error);
    } finally {
      setIsConfirming(false);
    }
  };

  const confirmRepository = confirmAction ? `${confirmAction.connection.owner}/${confirmAction.connection.name}` : "";

  return (
    <section className="flex w-full flex-col gap-4">
      <SettingsHeading
        title={t("github_development.settings.title")}
        description={t("github_development.settings.description")}
      />
      <form className="flex items-center gap-2" onSubmit={(event) => void handleConnect(event)}>
        <Input
          className="h-8 w-full max-w-md"
          value={repository}
          onChange={(event) => setRepository(event.target.value)}
          placeholder={t("github_development.settings.repository_placeholder")}
          autoComplete="off"
        />
        <Button type="submit" size="xl" loading={isConnecting} disabled={!repository.trim()}>
          {t("github_development.settings.connect")}
        </Button>
      </form>
      {connections === undefined ? (
        <Loader className="flex flex-col gap-3">
          <Loader.Item height="140px" />
        </Loader>
      ) : connections.length === 0 ? (
        <p className="text-body-xs-regular text-tertiary">{t("github_development.settings.empty")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {connections.map((connection) => (
            <RepositoryCard
              key={connection.id}
              connection={connection}
              onToggle={(item) => void handleToggle(item)}
              onConfirm={setConfirmAction}
            />
          ))}
        </div>
      )}
      <AlertModalCore
        isOpen={!!confirmAction}
        handleClose={() => setConfirmAction(null)}
        handleSubmit={() => void handleConfirm()}
        isSubmitting={isConfirming}
        variant={confirmAction?.type === "disconnect" ? "danger" : "primary"}
        title={
          confirmAction?.type === "disconnect"
            ? t("github_development.settings.disconnect")
            : t("github_development.settings.regenerate_secret")
        }
        content={
          confirmAction?.type === "disconnect"
            ? t("github_development.settings.disconnect_confirm", { repository: confirmRepository })
            : t("github_development.settings.regenerate_secret_confirm")
        }
        primaryButtonText={
          confirmAction?.type === "disconnect"
            ? {
                loading: t("github_development.settings.disconnect"),
                default: t("github_development.settings.disconnect"),
              }
            : {
                loading: t("github_development.settings.regenerate_secret"),
                default: t("github_development.settings.regenerate_secret"),
              }
        }
      />
    </section>
  );
}
