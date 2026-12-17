// Settings' keys for the model providers over the internet: one row each, with where to get a key, and its state.
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, Trash2 } from "lucide-react";
import { CLOUD_IDS, type CloudId, type SettingsView, type Source } from "../../shared/types";
import { Status } from "./Status";

const CLOUD: Record<CloudId, { name: string; url: string; note: string }> = {
  gemini: { name: "Google Gemini", url: "https://aistudio.google.com/apikey", note: "cloud.keys.gemini" },
  anthropic: { name: "Anthropic", url: "https://console.anthropic.com/settings/keys", note: "cloud.keys.anthropic" },
  openai: { name: "OpenAI", url: "https://platform.openai.com/api-keys", note: "cloud.keys.openai" },
  openrouter: { name: "OpenRouter", url: "https://openrouter.ai/keys", note: "cloud.keys.openrouter" },
};

interface Props {
  /** Which keys are saved, with a hint of each. */
  saved: SettingsView["ai"]["keys"];
  sources: Source[];
  /** What's typed and not saved yet, per provider. */
  keys: Partial<Record<CloudId, string>>;
  setKeys: Dispatch<SetStateAction<Partial<Record<CloudId, string>>>>;
  send: (patch: Record<string, unknown>) => Promise<SettingsView | null>;
}

export function CloudKeys({ saved, sources, keys, setKeys, send }: Props) {
  const { t } = useTranslation("settings");
  const source = (id: string) => sources.find((s) => s.id === id);
  const saveKey = async (id: CloudId, value: string) => {
    if (await send({ keys: { [id]: value } })) setKeys(({ [id]: _gone, ...rest }) => rest);
  };
  return (
    <>
      <h2>{t("cloud.keys.title")}</h2>
      <div className="box">
        <div className="rows">
          {CLOUD_IDS.map((id) => {
            const c = CLOUD[id],
              has = saved[id]?.set,
              typed = keys[id] ?? "";
            return (
              <div className="key-row" key={id}>
                <div>
                  <b>{c.name}</b>{" "}
                  <a className="link-btn" href={c.url} target="_blank" rel="noreferrer">
                    {t("cloud.keys.get")} <ExternalLink />
                  </a>
                  <small>{t(c.note)}</small>
                </div>
                <input
                  type="password"
                  autoComplete="off"
                  value={typed}
                  onChange={(e) => setKeys({ ...keys, [id]: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && typed.trim()) saveKey(id, typed.trim());
                  }}
                  placeholder={
                    has
                      ? t("cloud.keys.savedPlaceholder", { hint: saved[id].hint.slice(1) })
                      : t("cloud.keys.pastePlaceholder")
                  }
                  aria-label={t("cloud.keys.aria", { name: c.name })}
                />
                <span className="row end">
                  {typed.trim() ? (
                    <button className="btn primary small" onClick={() => saveKey(id, typed.trim())}>
                      {t("common:actions.save")}
                    </button>
                  ) : (
                    <Status
                      s={has ? source(id) : { id, name: c.name, group: "cloud", url: "", models: 0, note: "no key" }}
                    />
                  )}
                  {has && !typed.trim() && (
                    <button
                      className="icon-btn"
                      title={t("cloud.keys.removeTip", { name: c.name })}
                      onClick={() => saveKey(id, "")}
                    >
                      <Trash2 />
                    </button>
                  )}
                </span>
              </div>
            );
          })}
        </div>
        <span className="muted small">{t("cloud.keys.hint")}</span>
      </div>
    </>
  );
}
