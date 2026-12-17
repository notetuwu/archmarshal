// The history at the foot of the Source control tab, as VS Code's Graph: every commit of the repository (or of the
// branch you're on and its upstream) with its lanes drawn, the branches and tags on it as chips, and which commits are
// still to push (outgoing) or to pull (incoming). Pages of commits are read as the list is scrolled. A commit unfolds
// to its files (a click on one shows what the commit changed in it); pointing at one shows its whole message; a right
// click (or its ⋯) offers copying, a branch from it, checking it out and reverting it. A switch in the head shows the
// open file's own history instead (the timeline), as it was before. A commit asked for elsewhere (a click on a line's
// blame note, ../../git-prefs.ts: showCommit) is found in the graph, scrolled to and unfolded.
import { useEffect, useRef, useState } from "react";
import { kept } from "../../files";
import { commitWanted, onGitPrefs } from "../../git-prefs";
import type { HistoryProps } from "./common";
import { Graph } from "./Graph";
import { HistoryHead } from "./HistoryHead";
import { Timeline } from "./Timeline";

export function GitHistory(p: HistoryProps) {
  const { root, status, file } = p;
  const [all, setAll] = useState(() => kept.get("code-graph-all", true));
  const [own, setOwn] = useState(() => kept.get("code-graph-file", false));
  const fileMode = own && !!file;
  const locate = useRef<(() => void) | null>(null),
    again = useRef<(() => void) | null>(null);
  // A commit asked to be shown: the repository's graph, not the file's timeline.
  const wantedN = useRef(0);
  useEffect(
    () =>
      onGitPrefs(() => {
        const w = commitWanted();
        if (w && w.n !== wantedN.current && w.root === root && Date.now() - w.at < 1000) {
          wantedN.current = w.n;
          setOwn(false);
        }
      }),
    [root],
  );
  const head = (
    <HistoryHead
      p={p}
      fileMode={fileMode}
      all={all}
      setAll={setAll}
      own={own}
      setOwn={setOwn}
      locate={locate}
      again={again}
    />
  );
  return (
    <>
      {head}
      {p.open !== false && (
        <div className="gt-log">
          {fileMode ? (
            <Timeline
              root={root}
              file={file!}
              gitN={p.gitN}
              changed={file ? [...status.changes, ...status.staged].find((c) => c.path === file)?.x : undefined}
              onChange={p.onChange}
              onCommitFile={p.onCommitFile}
              again={again}
            />
          ) : (
            <Graph {...p} all={all} locate={locate} again={again} />
          )}
        </div>
      )}
    </>
  );
}
