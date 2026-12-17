// Mail in the frame: whether its view is loaded, an email a card asked to show, the unread count (with the alert
// for new mail), and what the chat's mail tools ask of it.
import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { AppInfo } from "../../shared/types";
import type { MailTarget } from "../mail";
import { api } from "../api";
import { i18n } from "../i18n";
import { listenDesk } from "../mailDesk";
import { conversationNow, whenSaid } from "../voice/Talk";
import type { View } from "./types";

export function useMail(
  apps: AppInfo[],
  setView: Dispatch<SetStateAction<View>>,
  openAppRef: MutableRefObject<(id: string, target?: unknown) => void>,
) {
  // Mail, once opened, stays loaded behind the other views; `mailTarget` is an email a card asked to be shown.
  const [mailOpened, setMailOpened] = useState(false);
  const [mailTarget, setMailTarget] = useState<MailTarget | null>(null);
  // Mail: how many conversations are unread, counted every minute once an account is connected (the number beside
  // Mail in the sidebar). When there are more than before and alerts are on (Mail's left bar), the newest is announced.
  const hasMail = apps.some((a) => a.id === "mail" && a.running);
  const [mailUnread, setMailUnread] = useState(0);
  const unreadWas = useRef(-1);
  useEffect(() => {
    if (!hasMail) return;
    const count = async () => {
      const total = (await api<{ total: number }>("/api/mail/unread").catch(() => null))?.total;
      if (total == null) return;
      const more = unreadWas.current >= 0 && total > unreadWas.current;
      unreadWas.current = total;
      setMailUnread(total);
      if (
        !more ||
        localStorage.getItem("portal-mail-notify") !== "on" ||
        typeof Notification === "undefined" ||
        Notification.permission !== "granted"
      )
        return;
      const newest = (
        await api<{ threads: { from: string; subject: string }[] }>(
          `/api/mail?${new URLSearchParams({ q: "in:inbox is:unread" })}`,
        ).catch(() => null)
      )?.threads[0];
      const shown = new Notification(newest ? newest.from : i18n.t("common:app.newMail"), {
        body: newest ? newest.subject : i18n.t("common:app.unreadMail", { count: total }),
        tag: "portal-mail",
      });
      shown.onclick = () => {
        window.focus();
        setMailOpened(true);
        setView({ kind: "mail" });
        shown.close();
      };
    };
    count();
    const timer = setInterval(count, 60_000);
    return () => clearInterval(timer);
  }, [hasMail]);
  // What the chat's mail tools ask Mail to do (src/mailDesk.ts): Mail is loaded for it, and comes to the front when the
  // turn is the person's own message (in the tab they're looking at).
  useEffect(
    () =>
      hasMail
        ? listenDesk((cmd) => {
            if (cmd.do !== "report") setMailOpened(true);
            if (cmd.front && document.visibilityState === "visible") {
              if (conversationNow()) void whenSaid().then(() => openAppRef.current("mail"));
              else openAppRef.current("mail");
            }
          })
        : undefined,
    [hasMail],
  );
  return { hasMail, mailOpened, setMailOpened, mailTarget, setMailTarget, mailUnread };
}
