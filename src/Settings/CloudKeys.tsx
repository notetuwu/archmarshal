// Settings' keys for the model providers over the internet: the
// connected ones first, then those that can be added (KeyRow.tsx).
import type { Dispatch, SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { CLOUD_IDS, type CloudId, type SettingsView, type Source } from "../../shared/types";
import { KeyRow } from "./KeyRow";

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
    const ok = !!(await send({ keys: { [id]: value } }));
    if (ok) setKeys(({ [id]: _gone, ...rest }) => rest);
    return ok;
  };
  const row = (id: CloudId) => (
    <KeyRow
      key={id}
      p={{ id, ...CLOUD[id] }}
      hint={saved[id]?.set ? saved[id].hint.slice(1) : ""}
      source={source(id)}
      typed={keys[id] ?? ""}
      setTyped={(s) => setKeys((k) => ({ ...k, [id]: s }))}
      save={(value) => saveKey(id, value)}
    />
  );
  const has = CLOUD_IDS.filter((id) => saved[id]?.set),
    more = CLOUD_IDS.filter((id) => !saved[id]?.set);
  return (
    <>
      {has.length > 0 && (
        <>
          <h2>{t("cloud.keys.connected")}</h2>
          <div className="box links">{has.map(row)}</div>
        </>
      )}
      {more.length > 0 && (
        <>
          <h2>{t("cloud.keys.add")}</h2>
          <div className="box links">{more.map(row)}</div>
        </>
      )}
      <p className="muted small">{t("cloud.keys.hint")}</p>
    </>
  );
}
