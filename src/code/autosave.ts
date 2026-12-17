// How and when files are saved in the code view (Settings → Code editor → Saving): by hand (Ctrl+S), by itself a
// moment after typing stops, or when the keyboard leaves the file or the window; and whether a file is formatted as
// it's saved (ext/format.ts). Remembered in the browser.
import { useSyncExternalStore } from "react";
import { kept } from "./files";

export interface AutoSave {
  mode: "off" | "delay" | "leave";
  /** For "delay": how long after the last key, in ms. */ delay: number;
  /** Formatted as it's saved (by hand or by itself). */ format: boolean;
}
const KEY = "code-autosave";
const clean = (v: Partial<AutoSave> | null): AutoSave => ({
  mode: v?.mode === "delay" || v?.mode === "leave" ? v.mode : "off",
  delay: Math.max(200, Math.min(60000, Number(v?.delay) || 1000)),
  format: v?.format === true,
});
let now = clean(kept.get<Partial<AutoSave> | null>(KEY, null));
const listeners = new Set<() => void>();
export const autoSave = () => now;
export function setAutoSave(next: Partial<AutoSave>) {
  now = clean({ ...now, ...next });
  kept.set(KEY, now);
  for (const l of listeners) l();
}
export function useAutoSave() {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, autoSave);
}
