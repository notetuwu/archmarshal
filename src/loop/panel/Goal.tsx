// The task a loop was given, at the top of its panel (LoopPanel.tsx).
import { useState } from "react";
import { useTranslation } from "react-i18next";

/** What was asked, in two lines at most until it's clicked (the conversation has it only inside its first round). */
export function Goal({ text }: { text: string }) {
  const { t } = useTranslation("projects");
  const [all, setAll] = useState(false);
  return (
    <button
      type="button"
      className={`loop-goal${all ? " open" : ""}`}
      aria-expanded={all}
      title={all ? t("loopPanel.collapseTip") : t("loopPanel.expandTip")}
      onClick={() => setAll((a) => !a)}
    >
      <span>
        <b>{t("loopPanel.task")}</b> {text}
      </span>
    </button>
  );
}
