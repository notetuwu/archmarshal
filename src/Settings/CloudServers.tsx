// Settings' list of servers of models over the internet (any OpenAI-like address), each changed or removed here.
import { useTranslation } from "react-i18next";
import { Pencil, Plus, Trash2 } from "lucide-react";
import type { ServerView, Source, SettingsView } from "../../shared/types";
import { onNetwork } from "./pages/NetworkPanel";
import { ServerForm, type Draft } from "./ServerForm";
import { Status } from "./Status";

interface Props {
  servers: ServerView[];
  sources: Source[];
  /** The server being written or changed (null: none); a new one has no saved twin yet. */
  draft: Draft | null;
  setDraft: (d: Draft | null) => void;
  send: (patch: Record<string, unknown>) => Promise<SettingsView | null>;
}

export function CloudServers({ servers, sources, draft, setDraft, send }: Props) {
  const { t } = useTranslation("settings");
  const source = (id: string) => sources.find((s) => s.id === id);
  const saveServers = async (list: Draft[]) => {
    if (await send({ servers: list })) setDraft(null);
  };
  return (
    <>
      <h2>{t("cloud.servers.title")}</h2>
      <div className="box">
        <span className="muted">{t("cloud.servers.about")}</span>
        {servers.some((p) => !onNetwork(p)) && (
          <div className="rows">
            {servers
              .filter((p) => !onNetwork(p))
              .map((p) =>
                draft?.id === p.id ? null : (
                  <div className="src" key={p.id}>
                    <b>{p.name || p.baseUrl}</b>
                    <span className="row">
                      <Status s={source(p.id)} />
                      <button
                        className="icon-btn"
                        title={p.name ? t("cloud.servers.editTip", { name: p.name }) : t("cloud.servers.editServerTip")}
                        onClick={() => setDraft({ ...p })}
                      >
                        <Pencil />
                      </button>
                      <button
                        className="icon-btn"
                        title={
                          p.name ? t("cloud.servers.removeTip", { name: p.name }) : t("cloud.servers.removeServerTip")
                        }
                        onClick={() => saveServers(servers.filter((x) => x.id !== p.id))}
                      >
                        <Trash2 />
                      </button>
                    </span>
                    <small>
                      {p.keyHint ? t("cloud.servers.withKey", { url: p.baseUrl, hint: p.keyHint }) : p.baseUrl}
                    </small>
                  </div>
                ),
              )}
          </div>
        )}
        {draft ? (
          <ServerForm draft={draft} setDraft={setDraft} servers={servers} saveServers={saveServers} />
        ) : (
          <div className="row">
            <button
              className="btn small"
              onClick={() => setDraft({ id: `s${Date.now().toString(36)}`, name: "", baseUrl: "", keyHint: "" })}
            >
              <Plus /> {t("cloud.servers.add")}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
