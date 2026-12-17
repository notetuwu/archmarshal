// What the terminal drawer keeps in the browser and how it makes a tab (Drawer.tsx): its height's bounds, the tabs'
// order as the person dragged them, and a tab from a session the server lists.
import type { TermInfo } from "../../../shared/term";
import type { Tab } from "../types";

/** A value kept in the browser, or `or` when there is none (or it can't be read). */
export const stored = <T>(key: string, or: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? or;
  } catch {
    return or;
  }
};
export const H_MIN = 120,
  H_OR = 260;

export const tabOf = (s: TermInfo): Tab => ({
  id: s.id,
  title: s.title,
  kind: s.kind,
  ...(s.savedId ? { savedId: s.savedId } : {}),
  ...(s.shell ? { shell: s.shell } : {}),
  folder: s.folder,
  ...(s.chat ? { chat: s.chat } : {}),
});
/** The tabs in the order the person dragged them into (kept in the browser), new ones at the end. */
export const ordered = (list: Tab[]) => {
  const order: string[] = stored("term-order", []);
  return [...list].sort((a, b) => (order.indexOf(a.id) + 1 || 1e9) - (order.indexOf(b.id) + 1 || 1e9));
};
export const keepOrder = (list: Tab[]) => localStorage.setItem("term-order", JSON.stringify(list.map((t) => t.id)));
