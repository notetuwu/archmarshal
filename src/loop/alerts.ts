// Telling the person: browser notifications when a loop is done, stopped, failed or wants an OK while they're
// elsewhere, and a mark in the tab's title while anything waits for them.
import { useEffect, useRef } from "react";
import i18n from "i18next";
import type { LoopState } from "../../shared/loop";
import { chatAlerts } from "../chatAlerts";
import { changes, useLoops } from "./store";
import { loopLikely, loopWords } from "./words";

// ---- Telling the person ----
/** Whether the browser may show notifications: "ask" when it hasn't been asked yet. */
export const alertsState = (): "on" | "off" | "ask" | "none" =>
  typeof Notification === "undefined"
    ? "none"
    : Notification.permission === "granted"
      ? "on"
      : Notification.permission === "denied"
        ? "off"
        : "ask";
export const askAlerts = () =>
  alertsState() === "ask"
    ? Notification.requestPermission().then(
        () => alertsState(),
        () => alertsState(),
      )
    : Promise.resolve(alertsState());

const MARK = "● ";
/** While something waits for the person, the tab's title says so with a mark before it (kept there when the title is
 *  set anew, as the theme does). */
function useTitleMark(on: boolean) {
  useEffect(() => {
    const put = () => {
      const bare = document.title.startsWith(MARK) ? document.title.slice(MARK.length) : document.title,
        want = on ? MARK + bare : bare;
      if (document.title !== want) document.title = want;
    };
    put();
    const el = document.querySelector("title"),
      seen = el ? new MutationObserver(put) : null;
    if (el) seen!.observe(el, { childList: true, characterData: true, subtree: true });
    return () => seen?.disconnect();
  }, [on]);
}

/** A loop that's done, stopped, failed or wants an OK while the person is elsewhere (another window, another chat):
 *  a notification that says which project and what happened; a click on it shows the chat. And the tab's title is
 *  marked while anything waits for them. `names`: a chat's project and title; `waits`: something else waits too. */
export function useLoopAlerts(
  names: (chatId: string) => { project: string; title: string } | undefined,
  open: (chatId: string) => void,
  waits: boolean,
) {
  const loops = useLoops(),
    now = useRef({ names, open });
  now.current = { names, open };
  useEffect(() => {
    const on = (chatId: string, l: LoopState, was?: LoopState) => {
      if (!was || was.status === l.status || !["done", "stopped", "failed", "waiting"].includes(l.status)) return;
      // (In front of them already: the chat's own panel says it.)
      const panel = document.querySelector<HTMLElement>(`[data-loop-chat="${CSS.escape(chatId)}"]`);
      if (document.hasFocus() && panel && panel.offsetParent !== null) return;
      if (alertsState() !== "on" || chatAlerts() === "off") return;
      const who = now.current.names(chatId),
        { words, why } = loopWords(l);
      const body =
        l.status === "done"
          ? i18n.t("projects:loop.alert.done")
          : loopLikely(l)
            ? i18n.t("projects:loop.alert.likely")
            : l.status === "waiting"
              ? why
                ? i18n.t("projects:loop.alert.waitingWhy", { why })
                : i18n.t("projects:loop.alert.waiting")
              : why
                ? i18n.t("projects:loop.alert.otherWhy", { status: words, why })
                : i18n.t("projects:loop.alert.other", { status: words });
      try {
        const shown = new Notification(
          `${who?.project ? `${who.project} · ` : ""}${who?.title || i18n.t("projects:loop.name")}`,
          { body, tag: `portal-loop-${chatId}` },
        );
        shown.onclick = () => {
          window.focus();
          now.current.open(chatId);
          shown.close();
        };
      } catch {
        /* the browser wouldn't */
      }
    };
    changes.add(on);
    return () => {
      changes.delete(on);
    };
  }, []);
  useTitleMark(waits || Object.values(loops).some((l) => l.status === "waiting"));
}
