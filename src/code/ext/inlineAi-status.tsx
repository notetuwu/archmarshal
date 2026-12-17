// The status bar's item for suggestions as you type (inlineAi.ts): that they're off, that one is being asked for,
// or why the last one didn't come. A click switches them on or off; with no model picked yet it opens the settings.
import { LoaderCircle, Lock, Sparkles, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { keysOf, label, run } from "../../commands";
import { setSuggest, useSuggest } from "./inlineAi-store";

/** `kept`: the file in front is kept from the model, so nothing is asked for it. */
export function AiStatus({ kept, say }: { kept?: boolean; say?: (text: string) => void }) {
  const { t } = useTranslation("codeTools");
  const { settings: s, loaded, asking, error } = useSuggest();
  if (!loaded) return null;
  const model = s.model.slice(s.model.indexOf("::") + 2),
    key = keysOf("editor.aiSuggest")[0];
  const flip = () => {
    if (!s.on && !s.model) {
      run("settings.editor");
      return;
    }
    void setSuggest({ on: !s.on }).then((err) => {
      if (err) say?.(s.on ? t("inlineAi.offError", { error: err }) : t("inlineAi.onError", { error: err }));
    });
  };
  // (Asked for by hand while they're off. While they're on, only the icon turns, so the bar doesn't jump at every pause.)
  if (asking && !s.on)
    return (
      <span className="cs-status-lsp cs-status-ai" title={t("inlineAi.asking", { model })}>
        <LoaderCircle className="spin" />
        {t("inlineAi.suggesting")}
      </span>
    );
  if (!s.on)
    return (
      <button
        type="button"
        className="cs-status-btn cs-status-ai"
        onClick={flip}
        title={
          !s.model
            ? t("inlineAi.noModelTip")
            : key
              ? t("inlineAi.offKeyTip", { model, key: label(key) })
              : t("inlineAi.offTip", { model })
        }
      >
        <Sparkles />
        {t("inlineAi.off")}
      </button>
    );
  if (kept)
    return (
      <span className="cs-status-lsp cs-status-ai" title={t("inlineAi.hiddenTip")}>
        <Lock />
        {t("inlineAi.hidden")}
      </span>
    );
  if (asking)
    return (
      <button
        type="button"
        className="cs-status-btn cs-status-ai on"
        onClick={flip}
        aria-label={t("inlineAi.suggesting")}
        title={t("inlineAi.askingOnTip", { model })}
      >
        <LoaderCircle className="spin" />
      </button>
    );
  if (error)
    return (
      <button
        type="button"
        className="cs-status-btn cs-status-ai warn"
        onClick={() => run("settings.editor")}
        title={t("inlineAi.errorTip", { error })}
      >
        <TriangleAlert />
        {t("inlineAi.error")}
      </button>
    );
  return (
    <button
      type="button"
      className="cs-status-btn cs-status-ai on"
      onClick={flip}
      aria-label={t("inlineAi.onAria")}
      title={t("inlineAi.onTip", { model })}
    >
      <Sparkles />
    </button>
  );
}
