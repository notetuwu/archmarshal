// Settings' Online models: Claude Code through its plan, the providers' keys, and servers at addresses of their own.
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import type { CloudId, ModelList, SettingsView } from "../../shared/types";
import { CloudKeys } from "./CloudKeys";
import { CloudServers } from "./CloudServers";
import { ClaudeWindow } from "./ClaudeWindow";
import type { Saving } from "./useAiSaving";
import type { Draft } from "./ServerForm";
import { DefaultModel } from "./DefaultModel";
import { Status } from "./Status";

interface Props {
  settings: SettingsView;
  saving: Saving;
  models: ModelList;
  send: (patch: Record<string, unknown>) => Promise<SettingsView | null>;
  keys: Partial<Record<CloudId, string>>;
  setKeys: Dispatch<SetStateAction<Partial<Record<CloudId, string>>>>;
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
}

export function CloudPage({ settings, saving, models, send, keys, setKeys, draft, setDraft }: Props) {
  const { t } = useTranslation("settings");
  const { sources } = models;
  const source = (id: string) => sources.find((s) => s.id === id);
  return (
    <>
      <DefaultModel ai={saving.ai} change={saving.change} models={models} />
      <h2>Claude Code</h2>
      <div className="box">
        <div className="box-head">
          <b>{t("cloud.plan")}</b>
          <Status
            s={
              source("claude-code") || {
                id: "claude-code",
                name: "Claude Code",
                group: "cloud",
                url: "",
                models: 0,
                note: "not found",
              }
            }
          />
        </div>
        <span className="muted">{source("claude-code") ? t("cloud.planFound") : t("cloud.planMissing")}</span>
        <ClaudeWindow ai={saving.ai} change={saving.change} />
      </div>

      <CloudKeys saved={settings.ai.keys} sources={sources} keys={keys} setKeys={setKeys} send={send} />
      <CloudServers servers={settings.ai.servers} sources={sources} draft={draft} setDraft={setDraft} send={send} />
    </>
  );
}
