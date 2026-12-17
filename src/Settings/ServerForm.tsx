// The form that adds or changes a server of models over the internet: its name, key and address.
import { useTranslation } from "react-i18next";
import { TriangleAlert } from "lucide-react";
import type { ServerView } from "../../shared/types";
import { keyInTheOpen } from "../../shared/network";

/** A server being written or changed, with the key typed for it. */
export type Draft = ServerView & { apiKey?: string };

interface Props {
  draft: Draft;
  setDraft: (d: Draft | null) => void;
  servers: ServerView[];
  saveServers: (list: Draft[]) => void;
}

export function ServerForm({ draft, setDraft, servers, saveServers }: Props) {
  const { t } = useTranslation("settings");
  return (
    <form
      className="box inset"
      onSubmit={(e) => {
        e.preventDefault();
        if (draft.baseUrl.trim())
          saveServers(
            servers.some((x) => x.id === draft.id)
              ? servers.map((x) => (x.id === draft.id ? draft : x))
              : [...servers, draft],
          );
      }}
    >
      <div className="grid3">
        <label className="field">
          {t("cloud.servers.name")}
          <input autoFocus value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <label className="field">
          {t("cloud.servers.key")}
          <input
            type="password"
            autoComplete="off"
            value={draft.apiKey ?? ""}
            onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })}
            placeholder={
              draft.keyHint
                ? t("cloud.servers.keySavedPlaceholder", { hint: draft.keyHint })
                : t("cloud.servers.keyPlaceholder")
            }
          />
        </label>
        <label className="field">
          {t("cloud.servers.address")}
          <input
            value={draft.baseUrl}
            onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })}
            placeholder="https://gateway.example.com/v1"
            spellCheck={false}
          />
        </label>
      </div>
      {keyInTheOpen(draft.baseUrl, !!(draft.apiKey?.trim() || draft.keyHint)) && (
        <span className="warn small">
          <TriangleAlert style={{ verticalAlign: "-0.15em" }} /> {t("network.keyInTheOpen")}
        </span>
      )}
      <div className="row">
        <button className="btn primary small" disabled={!draft.baseUrl.trim()}>
          {t("common:actions.save")}
        </button>
        <button type="button" className="btn small" onClick={() => setDraft(null)}>
          {t("common:actions.cancel")}
        </button>
      </div>
    </form>
  );
}
