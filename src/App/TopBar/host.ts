// The installed app's own window (Windows; server/src/desktop/own/), which has no title bar: this page draws one
// (TopBar.tsx) and asks the window for what its buttons do. Anywhere else (a browser, a phone) there's no such window.
import { useSyncExternalStore } from "react";

interface WebView {
  postMessage: (what: string) => void;
  addEventListener: (type: "message", f: (e: MessageEvent) => void) => void;
  removeEventListener: (type: "message", f: (e: MessageEvent) => void) => void;
}
const view = (window as { chrome?: { webview?: WebView } }).chrome?.webview;
/** Whether the page is in that window. */
export const ownWindow = !!view && window.top === window;

export interface HostState {
  /** It fills the screen. */ max: boolean;
  /** Another program's window is in front. */ away: boolean;
}
let state: HostState = { max: false, away: false };
const hear = new Set<() => void>();
/** "min", "max" (or back), "close", "top": its top edge is dragged, "drag": the bar is. */
type Ask = "min" | "max" | "close" | "top" | "drag" | "state" | "inspect" | `menu ${string}`;
/** ("inspect": the browser's tools; "menu …": what was picked for a right-click in an app's page.) */
export const askWindow = (what: Ask) => view?.postMessage(what);
/** Hears what the window says. */
export function onWindow(f: (what: string) => void) {
  if (!ownWindow) return () => {};
  const on = (e: MessageEvent) => f(String(e.data));
  view!.addEventListener("message", on);
  return () => view!.removeEventListener("message", on);
}

if (ownWindow) {
  document.documentElement.classList.add("own-window");
  view!.addEventListener("message", (e) => {
    const said = String(e.data);
    if (said.startsWith("menu ")) return;
    state = { max: said.startsWith("max"), away: said.endsWith("away") };
    for (const f of [...hear]) f();
  });
  askWindow("state");
  // A dialog that's open takes the whole page's clicks: the window's buttons still work over it.
  addEventListener(
    "click",
    (e) => {
      if ((e.target as Element).closest?.(".topbar")) return;
      for (const b of document.querySelectorAll<HTMLElement>(".tb-win button")) {
        const r = b.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX >= r.right || e.clientY < r.top || e.clientY >= r.bottom) continue;
        if (!e.clientX && !e.clientY) continue;
        e.stopPropagation();
        e.preventDefault();
        askWindow(b.dataset.does as "min");
        return;
      }
    },
    true,
  );
}
export const useHost = () =>
  useSyncExternalStore(
    (f) => {
      hear.add(f);
      return () => void hear.delete(f);
    },
    () => state,
  );
