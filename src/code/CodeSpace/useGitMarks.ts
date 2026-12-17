// Git's marks on the files (the main folder's and the other folders'), what a file is compared with for "Changes",
// and what the other folders' parts of the side bar report (their files, their changes on disk).
import { useCallback, useEffect, useMemo } from "react";
import type { GitMark } from "../FileTree";
import { parentsOf } from "../files";
import type { WithSave } from "./stages";

export function useGitMarks({
  git,
  extraGit,
  setExtraGit,
  setExtraFiles,
  ed,
  now,
  timers,
  patch,
  disk,
  docs,
  editors,
  tabs,
}: WithSave) {
  const gitMap = useMemo(() => {
    const m = new Map<string, GitMark>((git?.repo ? git.changes : []).map((c) => [c.path.replace(/\/+$/, ""), c.git]));
    for (const [prefix, marks] of Object.entries(extraGit)) for (const [p, g] of marks) m.set(prefix + p, g);
    return m;
  }, [git, extraGit]);
  // A file of another folder changed on disk (that folder's part of the side bar says so), or all of them may have.
  const extraDisk = useCallback(
    (path: string, kind: "add" | "change" | "remove", dir: boolean) => {
      ed.current?.lspTouched(dir ? undefined : [{ path, kind }]);
      for (const t of now.current.tabs) {
        if (t.at || t.web) continue;
        if (t.path === path && !dir) {
          clearTimeout(timers.current.get(path));
          if (kind === "remove") patch(path, { gone: true });
          else
            timers.current.set(
              path,
              window.setTimeout(() => {
                timers.current.delete(path);
                disk(path);
              }, 70),
            );
        } else if (dir && kind === "remove" && t.path.startsWith(`${path}/`)) patch(t.path, { gone: true });
      }
    },
    [disk, patch],
  );
  const extraAll = useCallback(
    (prefix: string) => {
      for (const t of now.current.tabs) if (!t.at && !t.web && t.path.startsWith(prefix)) disk(t.path);
    },
    [disk],
  );
  const gotGit = useCallback(
    (prefix: string, marks: Map<string, GitMark>) => setExtraGit((g) => ({ ...g, [prefix]: marks })),
    [],
  );
  const gotFiles = useCallback(
    (prefix: string, files: string[]) =>
      setExtraFiles((f) =>
        f[prefix] === files || (!files.length && !f[prefix]?.length) ? f : { ...f, [prefix]: files },
      ),
    [],
  );
  const gitDirs = useMemo(() => {
    const m = new Map<string, GitMark>();
    for (const [p, g] of gitMap)
      for (const u of parentsOf(p)) if (m.get(u) !== "M") m.set(u, g === "A" && !m.has(u) ? "A" : "M");
    return m;
  }, [gitMap]);
  /** What a file is compared with for "Changes": git's last commit; nothing ("") for a new file; null: nothing to show. */
  const originalOf = useCallback(
    (path: string): string | null => {
      const head = docs[path]?.head;
      if (head != null) return head;
      return gitMap.get(path) === "A" || parentsOf(path).some((u) => gitMap.get(u) === "A") ? "" : null;
    },
    [docs, gitMap],
  );
  // The marks beside the lines that differ from the last commit.
  useEffect(() => {
    if (editors)
      for (const t of tabs) if (!t.at && docs[t.path]?.state === "ready") editors.head(t.path, originalOf(t.path));
  }, [editors, tabs, docs, originalOf]);
  return { gitMap, gitDirs, originalOf, extraDisk, extraAll, gotGit, gotFiles };
}
export type GitMarksPart = ReturnType<typeof useGitMarks>;
