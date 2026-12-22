// The panel at the bottom of the window (Drawer.tsx draws it): whether it's open, which of its parts is in front (the
// terminals, or what the code view in front puts there: its problems and to-dos, as in VS Code), and where that view's
// side bar ends, since the panel lies beside it. A store of its own: the frame, the drawer and the code views share it.
import { useSyncExternalStore } from "react";

export const PANEL_PARTS = ["problems", "todos"] as const;
export type PanelPart = (typeof PANEL_PARTS)[number];
export type PanelTab = PanelPart | "terminal";
export const isPart = (id: string): id is PanelPart => (PANEL_PARTS as readonly string[]).includes(id);

/** What the code view that's shown gives the panel. */
export interface PanelFront {
  /** Where its side bar ends, from the page's left. */
  left: number;
  /** Its parts: each drawn into an element of its own, which the panel shows. */
  parts: { id: PanelPart; name: string; tip: string; badge: number; el: HTMLElement }[];
}
interface Panel {
  /** There's a panel on this page (not on a phone). */
  here: boolean;
  open: boolean;
  tab: PanelTab;
  front: PanelFront | null;
}

let now: Panel = { here: false, open: localStorage.getItem("term-open") === "1", tab: "terminal", front: null };
let owner: object | null = null;
const hear = new Set<() => void>();
export const panel = () => now;
export function setPanel(p: Partial<Panel>) {
  now = { ...now, ...p };
  if (p.open !== undefined) localStorage.setItem("term-open", p.open ? "1" : "0");
  for (const f of [...hear]) f();
}
const listen = (f: () => void) => {
  hear.add(f);
  return () => void hear.delete(f);
};
export const usePanel = () => useSyncExternalStore(listen, panel);

/** The part that's in front: the terminals when the one picked isn't on this page. */
export const tabShown = (p: Panel): PanelTab => (p.front?.parts.some((x) => x.id === p.tab) ? p.tab : "terminal");
/** Opens the panel at a part; when that's what shows already, folds it away (says whether it's open). */
export function togglePanel(tab: PanelTab): boolean {
  const open = !(now.open && tabShown(now) === tab);
  setPanel(open ? { open, tab } : { open });
  return open;
}
/** A code view that comes to the front, or changed, gives its parts; one that goes takes away only its own. */
export function givePanel(by: object, front: PanelFront) {
  owner = by;
  setPanel({ front });
}
export function leavePanel(by: object) {
  if (owner !== by) return;
  owner = null;
  setPanel({ front: null });
}
