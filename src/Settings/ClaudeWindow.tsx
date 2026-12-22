// How much of a code chat Claude keeps before Claude Code summarizes it (Settings → Online models → Claude Code).
import { useTranslation } from "react-i18next";
import type { AiDraft, Change } from "./useAiSaving";

const SIZES = [0, 200_000, 400_000, 1_000_000];

export function ClaudeWindow({ ai, change }: { ai: AiDraft; change: Change }) {
  const { t } = useTranslation("settings");
  return (
    <>
      <div className="set-row">
        <span>{t("cloud.window.name")}</span>
        <div className="seg">
          {SIZES.map((n) => (
            <button
              key={n}
              type="button"
              className={ai.claudeWindow === n ? "on" : ""}
              aria-pressed={ai.claudeWindow === n}
              onClick={() => change({ claudeWindow: n })}
            >
              {n === 0 ? t("cloud.window.auto") : n === 1_000_000 ? "1M" : `${n / 1000}k`}
            </button>
          ))}
        </div>
      </div>
      <span className="muted">{t("cloud.window.hint")}</span>
    </>
  );
}
