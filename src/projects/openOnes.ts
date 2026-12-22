// The projects the person goes between (Switch.tsx draws them): those opened lately, each where it first came in the
// row, so nothing moves when one is picked; and the one shown before this one (Alt+P). Kept in this browser.
import { useSyncExternalStore } from "react";
import { kept } from "../code/files";

const MOST = 6;
/** `row`: as they're drawn; `used`: the same, the latest first. */
interface Open {
  row: string[];
  used: string[];
  /** When each was last on the screen (ms): what finished since then is news. */
  left: Record<string, number>;
}
const was = kept.get<Partial<Open>>("projects-open", {});
let now: Open = { row: was.row || [], used: was.used || [], left: was.left || {} };
const fans = new Set<() => void>();
const set = (next: Open) => {
  now = next;
  kept.set("projects-open", next);
  for (const f of fans) f();
};

/** A project is shown. A seventh takes the place of the one left alone the longest. */
export function projectOpened(id: string) {
  if (now.used[0] === id) return;
  const used = [id, ...now.used.filter((x) => x !== id)].slice(0, MOST);
  const row = now.row.filter((x) => used.includes(x));
  set({ ...now, used, row: row.includes(id) ? row : [...row, id] });
}
/** A project leaves the screen (another view is shown, or the page is closed). */
export function projectLeft(id: string) {
  const left = Object.fromEntries(Object.entries(now.left).filter(([x]) => now.used.includes(x)));
  set({ ...now, left: { ...left, [id]: Date.now() } });
}
/** Taken out of the row (the project itself stays). */
export const projectClosed = (id: string) =>
  set({ ...now, row: now.row.filter((x) => x !== id), used: now.used.filter((x) => x !== id) });
/** The one shown before `id`, of those there are. */
export const projectBefore = (id: string, there: (id: string) => boolean) => now.used.find((x) => x !== id && there(x));

export const useOpenProjects = () =>
  useSyncExternalStore(
    (f) => {
      fans.add(f);
      return () => void fans.delete(f);
    },
    () => now,
  );
