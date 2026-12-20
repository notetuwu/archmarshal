// Follow: the editor goes where the harness is, until the person goes elsewhere; a file the person asked for (a
// click in a step) opens too. And what the harness is doing, as the tree and the tabs show it.
import { useCallback, useEffect, useMemo } from "react";
import { kept } from "../files";
import { DOING, LIVE, NOT_TEXT, type CodeSpaceProps } from "./common";
import type { WithMarks } from "./stages";

export function useFollow({
  pathOf,
  openFile,
  activity,
  follow,
  paused,
  setPaused,
  busy,
  setFollow,
  open,
  folder,
  took,
  t,
}: WithMarks) {
  const goTo = useCallback(
    (a: NonNullable<CodeSpaceProps["activity"]>) => {
      const path = pathOf(a.file, a.root);
      if (!path || NOT_TEXT.test(path)) return;
      openFile(path, { line: a.line, auto: true });
    },
    [openFile],
  );
  const actN = activity?.n;
  useEffect(() => {
    if (activity && follow && !paused) goTo(activity);
  }, [actN]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new run starts following again.
  useEffect(() => {
    if (busy) setPaused(false);
  }, [busy]);
  const toggleFollow = () => {
    if (follow && paused) {
      setPaused(false);
      if (activity?.live) goTo(activity);
      return;
    }
    setFollow(!follow);
    kept.set("code-follow", !follow);
    setPaused(false);
    if (!follow && activity?.live) goTo(activity);
  };
  const openN = open?.n;
  useEffect(() => {
    if (!open || !folder) return;
    // (A file in none of the folders gets a folder of its own made for it, and stays read only: it isn't the folder's
    // to keep. What follow opens is left strict: the harness's own plan file stays out of the editor.)
    const path = pathOf(open.file, open.root, true);
    if (!path) return;
    const ro = !pathOf(open.file, open.root);
    took();
    openFile(path, { pin: true, line: open.line, diff: open.diff, ro });
  }, [openN]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveAt = activity?.live && folder ? pathOf(activity.file, activity.root) : null;
  const doing = activity ? t(DOING[activity.kind] || "codeSpace.doing.other") : "";
  const liveLabel = activity ? t(LIVE[activity.kind] || "codeSpace.live.other") : "";
  const live = useMemo(() => (liveAt ? { path: liveAt, label: liveLabel } : null), [liveAt, liveLabel]);
  return { toggleFollow, liveAt, doing, live };
}
export type FollowPart = ReturnType<typeof useFollow>;
