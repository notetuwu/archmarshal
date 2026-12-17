// What is paced now, for the whole page: each answer's Pace by its key, the reply being said and its line (the island
// shows that), and who's told when any of it changes.
import type { Pace } from "./Pace";
import type { Timing } from "./said";

export const paces = new Map<string, Pace>();
/** The reply being said now (`live`), and its line (`said`; null when nothing's paced: the island shows what it always
 *  did); `version` counts the changes. */
export const st: { live: Pace | null; said: { text: string; t: Timing | null } | null; version: number } = {
  live: null,
  said: null,
  version: 0,
};
const fans = new Set<() => void>();
export function ping() {
  st.version++;
  for (const f of fans) f();
}
export const subscribe = (f: () => void) => {
  fans.add(f);
  return () => {
    fans.delete(f);
  };
};
