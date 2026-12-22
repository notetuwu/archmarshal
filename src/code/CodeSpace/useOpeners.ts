// What the tree, git and a page's preview do to the tabs: a file renamed or deleted, a commit's version of a file,
// what changed in a file, the folder's pages in a preview pane, and browser tabs.
import { useCallback } from "react";
import type { GitCommit } from "../../../shared/code";
import { baseName, friendly, getLog } from "../files";
import type { GitMark } from "../FileTree";
import { activate, groupOf, mapGroups, mapTabs, moveTab, tabsOf } from "../space";
import type { WithMarks } from "./stages";

export function useOpeners({
  tabs,
  ed,
  texts,
  setDocs,
  setSpace,
  dropTab,
  took,
  openFile,
  now,
  where,
  say,
  t,
}: WithMarks) {
  // ---- The tree's and git's own doings reach the tabs ----
  const renamed = (from: string, to: string) => {
    const move = (p: string) => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
    for (const t of tabs) {
      const next = move(t.path);
      if (next === t.path) continue;
      ed.current?.rename(t.path, next);
      const text = texts.current.get(t.path);
      if (text != null) {
        texts.current.delete(t.path);
        texts.current.set(next, text);
      }
    }
    setDocs((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [move(k), v])));
    setSpace((s) =>
      mapGroups(s, (g) => ({
        ...g,
        tabs: g.tabs.map((t) => ({ ...t, path: move(t.path) })),
        active: g.active ? move(g.active) : g.active,
      })),
    );
  };
  const deleted = (path: string) => {
    for (const t of tabs) if (!t.at && !t.web && (t.path === path || t.path.startsWith(`${path}/`))) dropTab(t.path);
  };
  /** What a commit changed in a file: a tab of its own, read-only. */
  const openCommitFile = useCallback(
    (file: string, c: Pick<GitCommit, "id" | "short" | "subject">) => {
      took();
      openFile(`git:${c.short}:${file}`, { diff: true, at: { rev: c.id, short: c.short, file, subject: c.subject } });
    },
    [openFile, took],
  );
  /** What changed in a file since the last commit (a deleted one: as the last commit has it, all taken out). */
  const openChange = useCallback(
    (path: string, mark: GitMark) => {
      const root = now.current.folder;
      took();
      if (mark !== "D" || !root) return openFile(path, { pin: false, diff: true });
      getLog(where(path).root, where(path).rel)
        .then((l) => {
          const c = l.commits[0];
          if (c)
            openFile(`git:deleted:${path}`, {
              diff: true,
              at: { rev: c.id, short: "deleted", file: path, subject: t("codeSpace.deleted.subject") },
            });
          else say(t("codeSpace.deleted.noCommit", { file: baseName(path) }));
        })
        .catch((e) => say(friendly(e)));
    },
    [openFile, took, say, t],
  );
  /** The folder's pages as a browser shows them, at one of its pages: in a pane beside the file's (the one preview
   *  there is goes to that page instead). */
  const openWeb = useCallback(
    (file: string) => {
      const s = now.current.space,
        key = "web:preview",
        from = groupOf(s, file);
      if (tabsOf(s).some((t) => t.path === key))
        return setSpace((x) =>
          activate(
            mapTabs(x, (t) => (t.path === key ? { ...t, web: { path: file } } : t)),
            key,
            false,
          ),
        );
      openFile(key, { pin: true, web: { path: file }, group: from?.id });
      setSpace((x) => {
        const g = groupOf(x, key);
        return g
          ? { ...moveTab(x, key, { edge: "right", of: g.id }), focus: x.focus === g.id && from ? from.id : x.focus }
          : x;
      });
    },
    [openFile],
  );
  /** A browser tab, moved about as a file's is: a new one, or the one that is at that server already. */
  const openSite = useCallback(
    (url = "") => {
      took();
      const at = url && new URL(url).origin;
      const had = at && tabsOf(now.current.space).find((t) => t.web?.site && t.web.path.startsWith(`${at}/`));
      if (had && had.web!.path !== url)
        setSpace((x) => mapTabs(x, (t) => (t.path === had.path ? { ...t, web: { path: url, site: true } } : t)));
      openFile(had ? had.path : `web:site:${Date.now().toString(36)}`, { pin: true, web: { path: url, site: true } });
    },
    [openFile, took],
  );
  return { renamed, deleted, openCommitFile, openChange, openWeb, openSite };
}
export type OpenersPart = ReturnType<typeof useOpeners>;
