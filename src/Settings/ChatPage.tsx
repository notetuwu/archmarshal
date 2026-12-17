// Settings' Chat: the model a new chat starts with, helpers, Ollama's context, suggestions, own instructions, alerts.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ModelList } from "../../shared/types";
import { ChatAlertsSetting } from "../ChatIsland";
import { setSuggestOn, suggestOn } from "../Suggest";
import { formatNumber } from "../i18n/format";
import type { AiDraft, Change } from "./useAiSaving";

interface Props {
  ai: AiDraft;
  change: Change;
  models: ModelList;
  brand: string;
  setNote: (s: string) => void;
}

export function ChatPage({ ai, change, models, brand, setNote }: Props) {
  const { t } = useTranslation("settings");
  const [suggesting, setSuggesting] = useState(suggestOn);
  return (
    <>
      <p className="lead">{t("chat.lead", { brand })}</p>
      <div className="box">
        <div className="grid2">
          <label className="field">
            {t("chat.defaultModel")}
            <select value={ai.defaultModel} onChange={(e) => change({ defaultModel: e.target.value })}>
              <option value="">{t("chat.firstWithTools")}</option>
              {models.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.provider})
                </option>
              ))}
            </select>
          </label>
          <label className="field" title={t("chat.helpersTip")}>
            {t("chat.helpers")}
            <select value={ai.localHelpers} onChange={(e) => change({ localHelpers: Number(e.target.value) })}>
              {[1, 2, 3, 4, 6, 8].map((n) => (
                <option key={n} value={n}>
                  {n === 1 ? t("chat.isDefault", { value: formatNumber(1) }) : formatNumber(n)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            {t("chat.ollamaContext")}
            <select value={ai.numCtx} onChange={(e) => change({ numCtx: Number(e.target.value) })}>
              {[4096, 8192, 16384, 32768, 65536, 131072].map((n) => (
                <option key={n} value={n}>
                  {n === 16384 ? t("chat.isDefault", { value: formatNumber(n) }) : formatNumber(n)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={suggesting}
            onChange={(e) => {
              setSuggestOn(e.target.checked);
              setSuggesting(e.target.checked);
            }}
          />
          <span>
            {t("chat.suggest")} <span className="muted">{t("chat.suggestHint")}</span>
          </span>
        </label>
        <label className="field">
          {t("chat.instructions")}
          <textarea
            rows={5}
            value={ai.instructions}
            onChange={(e) => change({ instructions: e.target.value }, true)}
            placeholder={t("chat.instructionsPlaceholder")}
          />
        </label>
        <ChatAlertsSetting onNote={setNote} />
      </div>
    </>
  );
}
