// How the person is told that a chat needs them (Settings → Chat): not at all, by the island at the top of
// the window (ChatIsland.tsx), or by the island and a notification on the desktop while the window isn't in front.
// Kept in the browser, as whether it may show notifications is the browser's too.
import { useSyncExternalStore } from "react";

export type ChatAlerts = "off" | "app" | "desktop";
const KEY = "portal-chat-alerts";
const read = (): ChatAlerts => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "off" || v === "desktop" ? v : "app";
  } catch {
    return "app";
  }
};
let now = read();
const subs = new Set<() => void>();

/** What was chosen ("app" until something else is). */
export const chatAlerts = () => now;
export function setChatAlerts(v: ChatAlerts) {
  now = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* storage blocked: kept for this page */
  }
  for (const f of subs) f();
}
// (Another tab of the page changed it: followed here too.)
const subscribe = (f: () => void) => {
  subs.add(f);
  const other = (e: StorageEvent) => {
    if (e.key === KEY) {
      now = read();
      f();
    }
  };
  addEventListener("storage", other);
  return () => {
    subs.delete(f);
    removeEventListener("storage", other);
  };
};
export const useChatAlerts = () => useSyncExternalStore(subscribe, chatAlerts);

/** Whether the desktop may be told now: chosen, and the browser allows it. */
export const desktopAlerts = () =>
  now === "desktop" && typeof Notification !== "undefined" && Notification.permission === "granted";
