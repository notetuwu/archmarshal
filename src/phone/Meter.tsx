// The circle in the phone's top bar, beside the chat's menu, and the sheet it opens. For a model on this computer or the
// person's network: how full its context is with this chat (and summarizing it now). For one over the internet: how
// much of its plan or key is used (the Claude plan's limits, a Gemini model's requests today, an OpenRouter key's
// credit; server/limits/), with the context under it, as the Claude app shows it.
// useMeter.ts reads what it shows; MeterSheet.tsx is the sheet.
import { useTranslation } from "react-i18next";

export { useMeter, type Ring } from "./useMeter";
export { MeterSheet } from "./MeterSheet";

export function MeterButton({
  percent,
  usage,
  onOpen,
}: {
  percent: number | null;
  usage: boolean;
  onOpen: () => void;
}) {
  const { t } = useTranslation("common");
  if (percent === null) return null;
  const p = Math.round(percent),
    tone = p >= 100 ? "out" : p >= 80 ? "near" : "";
  return (
    <button
      type="button"
      className={`ph-meter ${tone}`}
      aria-label={usage ? t("phone.meter.usageAria", { percent: p }) : t("phone.meter.contextAria", { percent: p })}
      onClick={onOpen}
    >
      <svg viewBox="0 0 36 36">
        <circle cx="18" cy="18" r="15" className="track" />
        <circle
          cx="18"
          cy="18"
          r="15"
          className="used"
          strokeDasharray={`${Math.min(100, p) * 0.9425} 94.25`}
          transform="rotate(-90 18 18)"
        />
      </svg>
      <span>{p}</span>
    </button>
  );
}
