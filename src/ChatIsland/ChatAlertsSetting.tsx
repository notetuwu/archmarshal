// The setting for the island's notices (Settings → Chat): off, in the app, or on the desktop too.
import { useTranslation } from "react-i18next";
import { setChatAlerts, useChatAlerts, type ChatAlerts } from "../chatAlerts";

const OPTIONS: [ChatAlerts, string][] = [
  ["off", "island.alerts.options.off"],
  ["app", "island.alerts.options.app"],
  ["desktop", "island.alerts.options.desktop"],
];
/** The setting (Settings → Chat). The desktop asks the browser first; `onNote` says why it can't. */
export function ChatAlertsSetting({ onNote }: { onNote: (note: string) => void }) {
  const { t } = useTranslation("common");
  const mode = useChatAlerts();
  const pick = async (v: ChatAlerts) => {
    if (v === "desktop") {
      if (typeof Notification === "undefined") return onNote(t("island.alerts.unsupported"));
      const may =
        Notification.permission === "default"
          ? await Notification.requestPermission().catch(() => "denied" as const)
          : Notification.permission;
      if (may !== "granted") return onNote(t("island.alerts.blocked"));
    }
    setChatAlerts(v);
    onNote(t("actions.saved"));
  };
  return (
    <div className="row">
      <span title={t("island.alerts.tip")}>{t("island.alerts.label")}</span>
      <div className="seg">
        {OPTIONS.map(([v, label]) => (
          <button key={v} type="button" className={mode === v ? "on" : ""} onClick={() => pick(v)}>
            {t(label)}
          </button>
        ))}
      </div>
    </div>
  );
}
