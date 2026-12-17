// What the person chose for source control in the editor (Settings → Code editor → Source control): whether the
// cursor's line says who last changed it (blame, ext/blame.ts), and which model reviews the changes before a commit
// (GitPanels.tsx). Remembered in the browser. Also two small signals between parts that don't know each other: git
// moved (a commit, a save: blame is read again), and a commit to show in the history (a click on a blame note).
// Nothing of the editor is loaded by this file.
import { useSyncExternalStore } from "react";
import { kept } from "./files";

export interface GitPrefs {
  /** The cursor's line says who last changed it, when, and the commit's first line. */
  blame: boolean;
  /** The model that reviews the changes, as the model list names it; "" for the one a new chat starts with. */
  reviewModel: string;
}
const KEY = "code-git-prefs";
const clean = (v: Partial<GitPrefs> | null): GitPrefs => ({
  blame: v?.blame !== false,
  reviewModel: typeof v?.reviewModel === "string" ? v.reviewModel : "",
});
let now = clean(kept.get<Partial<GitPrefs> | null>(KEY, null));
const listeners = new Set<() => void>();
const tell = () => {
  for (const l of listeners) l();
};
export const gitPrefs = () => now;
export function setGitPrefs(next: Partial<GitPrefs>) {
  now = clean({ ...now, ...next });
  kept.set(KEY, now);
  tell();
}
export function useGitPrefs() {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, gitPrefs);
}
/** Other code that wants to know when anything here changed. */
export function onGitPrefs(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

let version = 0;
/** A number that changes whenever git or a saved file may have moved on (blame is asked for again then). */
export const gitVersion = () => version;
export function gitMoved() {
  version++;
  tell();
}

/** A commit someone asked to see in the history (`n` new for each ask; `at` when it was asked). */
export interface CommitWanted {
  root: string;
  id: string;
  n: number;
  at: number;
  done?: boolean;
}
let wanted: CommitWanted | null = null,
  wantedN = 0;
export const commitWanted = () => wanted;
export function showCommit(root: string, id: string) {
  wanted = { root, id, n: ++wantedN, at: Date.now() };
  tell();
}
