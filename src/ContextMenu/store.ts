// The menu that's open from a list of entries: opened from anywhere (`openMenu`, general.ts), drawn once (Host.tsx).
import { useSyncExternalStore } from "react";
import type { LucideIcon } from "lucide-react";

/** An entry; "-" is a line between groups (left out at the ends and beside another). */
export type Entry =
  | {
      icon?: LucideIcon;
      label: string;
      /** The key it has, or a note, at the right. */ hint?: string;
      title?: string;
      off?: boolean;
      run: () => void;
    }
  | "-"
  | false
  | null
  | undefined
  | "";
interface Open {
  x: number;
  y: number;
  entries: Entry[];
  /** A page in the page (an app's) was clicked: a click in it closes the menu only through a cover over it. */
  cover?: boolean;
  /** It's gone, whether something in it was picked or not. */ gone?: () => void;
}
let now: Open | null = null;
const hear = new Set<() => void>();
const say = () => {
  for (const f of [...hear]) f();
};

export function closeMenu() {
  if (!now) return;
  const was = now;
  now = null;
  was.gone?.();
  say();
}
export function openAt(o: Open) {
  closeMenu();
  now = o;
  say();
}
export const useOpenMenu = () =>
  useSyncExternalStore(
    (f) => {
      hear.add(f);
      return () => void hear.delete(f);
    },
    () => now,
  );
