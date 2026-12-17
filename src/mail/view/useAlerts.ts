// Mail's desktop notifications of new mail: on or off, asked of the browser first.
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { NOTIFY } from "../places";

export function useAlerts(say: (text: string) => void) {
  const { t } = useTranslation("mail");
  const [notify, setNotify] = useState(
    () =>
      localStorage.getItem(NOTIFY) === "on" &&
      typeof Notification !== "undefined" &&
      Notification.permission === "granted",
  );
  const alerts = async () => {
    if (notify) {
      localStorage.setItem(NOTIFY, "off");
      return setNotify(false);
    }
    if (typeof Notification === "undefined") return say(t("toast.noNotifications"));
    if ((await Notification.requestPermission()) !== "granted") return say(t("toast.notificationsBlocked"));
    localStorage.setItem(NOTIFY, "on");
    setNotify(true);
    say(t("toast.alertsOn"));
  };
  return { notify, alerts };
}
