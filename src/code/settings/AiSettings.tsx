// Settings → Code editor → Suggestions as you type: whether a model suggests what comes next in the editor
// (../ext/inlineAi/), which model, how long it waits after the last key, and how much it may suggest. Off until
// switched on here; everything is saved as it's changed (the server keeps it, server/code/complete/).
import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import type { ModelList } from "../../../shared/types";
import { useTranslation } from "react-i18next";
import { api } from "../../api";
import { formatNumber } from "../../i18n/format";
import { keysOf, label, useKeysVersion } from "../../commands";
import { loadSuggest, setSuggest, useSuggest, type SuggestSize } from "../ext/inlineAi/store";
import { ModelPick } from "./ModelPick";
import "../css/inlineai.css";

/** The waits to choose from, and their names (keys of the codeTools texts). */
const DELAYS: [ms: number, name: string][] = [
  [200, "ai.delay.instant"],
  [400, "ai.delay.short"],
  [800, "ai.delay.medium"],
  [1500, "ai.delay.long"],
];
/** How much a suggestion may be: its name and its tooltip (keys of the codeTools texts). */
const SIZES: [id: SuggestSize, name: string, about: string][] = [
  ["line", "ai.size.line", "ai.size.lineTip"],
  ["lines", "ai.size.lines", "ai.size.linesTip"],
  ["block", "ai.size.block", "ai.size.blockTip"],
];

export function AiSettings() {
  const { t } = useTranslation("codeTools");
  const { settings: s, loaded, unread } = useSuggest();
  const [models, setModels] = useState<ModelList | null>(null);
  const [failed, setFailed] = useState("");
  const [note, setNote] = useState("");
  useKeysVersion();
  useEffect(() => {
    void loadSuggest();
    api<ModelList>("/api/models").then(setModels, (e) => setFailed((e as Error).message));
  }, []);
  const change = (patch: Parameters<typeof setSuggest>[0]) => {
    setNote("");
    void setSuggest(patch).then((err) => setNote(err ? t("ai.saveError", { error: err }) : ""));
  };
  const picked = models?.models.find((m) => m.id === s.model);
  const name = s.model.slice(s.model.indexOf("::") + 2);
  const askKey = keysOf("editor.aiSuggest")[0];
  /** Switching on without a model picked takes the first one on this computer that's ready, when there is one. */
  const flip = (on: boolean) => {
    const first = on && !s.model ? models?.models.find((m) => m.local && !m.starts) : undefined;
    change(first ? { on, model: first.id } : { on });
  };
  if (!loaded && unread)
    return (
      <div className="box ai-set">
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.loadError", { error: unread })}
        </span>
        <div>
          <button type="button" className="btn" onClick={() => void loadSuggest()}>
            {t("common:actions.tryAgain")}
          </button>
        </div>
      </div>
    );
  if (!loaded)
    return (
      <div className="box">
        <span className="muted">{t("history.loadingShort")}</span>
      </div>
    );
  return (
    <div className="box ai-set">
      <label className="check">
        <input type="checkbox" checked={s.on} onChange={(e) => flip(e.target.checked)} /> {t("ai.on")}
      </label>
      <span className="muted small">{askKey ? t("ai.onKeyHint", { key: label(askKey) }) : t("ai.onHint")}</span>
      <label className="check">
        <input type="checkbox" checked={s.wake} onChange={(e) => change({ wake: e.target.checked })} /> {t("ai.wake")}
      </label>
      <span className="muted small">{t("ai.wakeHint")}</span>
      <div className="ai-set-rows">
        <div className="ai-set-row">
          <span>{t("ai.model")}</span>
          <ModelPick models={models} failed={failed} value={s.model} onChange={(model) => change({ model })} />
        </div>
        <div className="ai-set-row">
          <span>{t("ai.delay.label")}</span>
          <div className="seg" role="group" aria-label={t("ai.delay.label")}>
            {DELAYS.map(([ms, n]) => (
              <button
                type="button"
                key={ms}
                className={s.delay === ms ? "on" : ""}
                aria-pressed={s.delay === ms}
                title={t("ai.delay.tip", { seconds: formatNumber(ms / 1000) })}
                onClick={() => change({ delay: ms })}
              >
                {t(n)}
              </button>
            ))}
          </div>
        </div>
        <div className="ai-set-row">
          <span>{t("ai.size.label")}</span>
          <div className="seg" role="group" aria-label={t("ai.size.label")}>
            {SIZES.map(([id, n, about]) => (
              <button
                type="button"
                key={id}
                className={s.size === id ? "on" : ""}
                aria-pressed={s.size === id}
                title={t(about)}
                onClick={() => change({ size: id })}
              >
                {t(n)}
              </button>
            ))}
          </div>
        </div>
      </div>
      {note && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {note}
        </span>
      )}
      {s.on && !s.model && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.pickModel")}
        </span>
      )}
      {s.model && models && !picked && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.unavailable", { model: name })}
        </span>
      )}
      {picked?.place === "online" && picked.providerId !== "claude-code" && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.online", { model: picked.name, provider: picked.provider })}
        </span>
      )}
      {picked?.place === "network" && (
        <span className="muted small">{t("ai.network", { model: picked.name, machine: picked.provider })}</span>
      )}
      {picked?.providerId === "claude-code" && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.claudeCode", { model: picked.name })}
        </span>
      )}
      {picked?.starts && (
        <span className="ai-set-warn">
          <TriangleAlert />
          {t("ai.notRunning", { model: picked.name })}
        </span>
      )}
      <span className="muted small">
        {t("ai.privacy")}
        {picked?.providerId === "ollama" ? ` ${t("ai.ollama")}` : ""}
      </span>
    </div>
  );
}
