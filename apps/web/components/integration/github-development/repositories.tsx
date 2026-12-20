/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

import { useState } from "react";
import useSWR from "swr";
// plane imports
import { Button } from "@makeplane/propel/components/button";
import { Icon } from "@makeplane/propel/components/icon";
import { IconButton } from "@makeplane/propel/components/icon-button";
import { Input, InputGroup } from "@makeplane/propel/components/input";
import { Switch } from "@makeplane/propel/components/switch";
import {
  CopyOutline,
  DeleteOutline,
  HideOutline,
  NewTabOutline,
  RefreshOutline,
  ShowOutline,
} from "@makeplane/propel/icons";
import { ConfirmDialog } from "@plane/blocks/dialog";
import { Loader } from "@plane/blocks/skeleton";
import { setToast } from "@plane/blocks/toast";
import { useTranslation } from "@plane/i18n";
import type { TGithubRepositoryConnection } from "@plane/types";
import { calculateTimeAgo, copyTextToClipboard } from "@plane/utils";
// components
import { SettingsHeading } from "@/components/settings/heading";
// hooks
import { usePlatformOS } from "@/hooks/use-platform-os";
// services
import { GithubDevelopmentService } from "@/services/github-development.service";

const githubDevelopmentService = new GithubDevelopmentService();

const GITHUB_REPOSITORY_CONNECTIONS = (workspaceSlug: string) => `GITHUB_REPOSITORY_CONNECTIONS_${workspaceSlug}`;

type TConfirmAction = { type: "disconnect" | "regenerate"; connection: TGithubRepositoryConnection } | null;

function CopyField({ label, value, secret = false }: { label: string; value: string; secret?: boolean }) {
  const { t } = useTranslation();
  const { isMobile } = usePlatformOS();
  const [revealed, setRevealed] = useState(false);

  const handleCopy = () => {
    copyTextToClipboard(value)
      .then(() => setToast({ type: "success", title: t("github_development.settings.copied") }))
      .catch(() => setToast({ type: "error", title: t("github_development.settings.error") }));
  };

  return (
    <div className="flex flex-col gap-1">
      <span className="text-caption-md-medium text-tertiary">{label}</span>
      <InputGroup size="md">
        <Input size="md" readOnly type={secret && !revealed ? "password" : "text"} value={value} aria-label={label} />
        {secret && (
          <IconButton
            type="button"
            variant="ghost"
            size="xs"
            aria-label={t(revealed ? "github_development.settings.hide" : "github_development.settings.show")}
            aria-pressed={revealed}
            showTooltip={!isMobile}
            onClick={() => setRevealed((current) => !current)}
            icon={<Icon icon={revealed ? HideOutline : ShowOutline} />}
          />
        )}
        <IconButton
          type="button"
          variant="ghost"
          size="xs"
          aria-label={t("github_development.settings.copy")}
          showTooltip={!isMobile}
          onClick={handleCopy}
          icon={<Icon icon={CopyOutline} />}
        />
      </InputGroup>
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
  const { isMobile } = usePlatformOS();

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-subtle bg-layer-1 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <a
            href={connection.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 truncate text-body-sm-medium text-primary hover:underline"
          >
            {connection.owner}/{connection.name}
            <NewTabOutline className="size-3 shrink-0 text-tertiary" />
          </a>
          <span className="text-caption-sm-regular text-tertiary">
            {connection.last_delivery_at
              ? t("github_development.settings.last_delivery", { time: calculateTimeAgo(connection.last_delivery_at) })
              : t("github_development.settings.no_delivery")}
            {" · "}
            {t("github_development.settings.linked_count", { count: connection.links_count ?? 0 })}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Switch
            size="md"
            checked={connection.is_active}
            onCheckedChange={() => onToggle(connection)}
            aria-label={t("github_development.settings.active")}
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("github_development.settings.regenerate_secret")}
            showTooltip={!isMobile}
            onClick={() => onConfirm({ type: "regenerate", connection })}
            icon={<Icon icon={RefreshOutline} />}
          />
          <IconButton
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("github_development.settings.disconnect")}
            showTooltip={!isMobile}
            onClick={() => onConfirm({ type: "disconnect", connection })}
            icon={<Icon icon={DeleteOutline} />}
          />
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
    setToast({ type: "error", title: message ?? t("github_development.settings.error") });
  };

  const handleConnect = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!repository.trim()) return;
    setIsConnecting(true);
    try {
      const connection = await githubDevelopmentService.connectRepository(workspaceSlug, repository.trim());
      await mutate((current) => [connection, ...(current ?? [])], { revalidate: false });
      setRepository("");
      setToast({
        type: "success",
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

  const isDisconnect = confirmAction?.type === "disconnect";
  const confirmRepository = confirmAction ? `${confirmAction.connection.owner}/${confirmAction.connection.name}` : "";
  const confirmLabel = isDisconnect
    ? t("github_development.settings.disconnect")
    : t("github_development.settings.regenerate_secret");

  return (
    <section className="flex w-full flex-col gap-4">
      <SettingsHeading
        title={t("github_development.settings.title")}
        description={t("github_development.settings.description")}
      />
      <form className="flex items-center gap-2" onSubmit={(event) => void handleConnect(event)}>
        <div className="w-full max-w-md">
          <Input
            size="md"
            value={repository}
            onChange={(event) => setRepository(event.target.value)}
            placeholder={t("github_development.settings.repository_placeholder")}
            aria-label={t("github_development.settings.repository_placeholder")}
            autoComplete="off"
          />
        </div>
        <Button
          variant="primary"
          size="md"
          stretch="auto"
          type="submit"
          label={t("github_development.settings.connect")}
          loading={isConnecting}
          disabled={!repository.trim()}
        />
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
      <ConfirmDialog
        isOpen={!!confirmAction}
        handleClose={() => setConfirmAction(null)}
        handleSubmit={handleConfirm}
        isSubmitting={isConfirming}
        variant={isDisconnect ? "danger" : "primary"}
        title={confirmLabel}
        content={
          isDisconnect
            ? t("github_development.settings.disconnect_confirm", { repository: confirmRepository })
            : t("github_development.settings.regenerate_secret_confirm")
        }
        primaryButtonText={{ loading: confirmLabel, default: confirmLabel }}
      />
    </section>
  );
}
