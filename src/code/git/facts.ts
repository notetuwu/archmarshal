// What the Source control tab's buttons and menus ask of git's state: is there anything to commit, can it be pushed,
// is there anything to sync (and how much, as "2↓ 1↑").
import type { GitStatus } from "../git-types";

export function changesFacts(st: GitStatus, message: string) {
  const any = st.staged.length + st.changes.length + st.conflicts.length > 0;
  const merging = st.doing === "merge";
  const toCommit = any || merging;
  const hasMsg = !!message.trim() || (merging && !!st.mergeMsg);
  const where = st.branch || st.head || "HEAD";
  const canPush = !!st.remotes.length && !st.detached && !st.unborn && !!st.branch;
  const syncs = !!st.upstream && !st.gone && (st.ahead > 0 || st.behind > 0);
  const ab = `${st.behind ? `${st.behind}↓` : ""}${st.ahead && st.behind ? " " : ""}${st.ahead ? `${st.ahead}↑` : ""}`;
  return { any, merging, toCommit, hasMsg, where, canPush, syncs, ab };
}
export type Facts = ReturnType<typeof changesFacts>;
