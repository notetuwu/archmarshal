// The folder's listings, which folders are open (remembered per folder), and what changed a moment ago.
import { useCallback, useEffect, useRef, useState } from "react";
import { dirName, friendly, getTree, kept, parentsOf } from "../files";
import { under } from "./helpers";
import type { TreeDir } from "./types";

/** The folder's listings, which folders are open (remembered per folder), and what changed a moment ago. */
export function useTree(root: string | null) {
  const [dirs, setDirs] = useState<Record<string, TreeDir>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  /** Paths that changed just now, with a number that is new for every change (so the highlight starts again). */
  const [recent, setRecent] = useState<Record<string, number>>({});
  const rootRef = useRef(root),
    dirsRef = useRef(dirs),
    pending = useRef(new Set<string>()),
    timer = useRef(0),
    stamp = useRef(0);
  rootRef.current = root;
  dirsRef.current = dirs;

  const load = useCallback((dir: string, quiet = false): Promise<void> => {
    const r = rootRef.current;
    if (!r) return Promise.resolve();
    if (!quiet) setDirs((d) => ({ ...d, [dir]: { ...d[dir], loading: true, error: undefined } }));
    return getTree(r, dir)
      .then((list) => {
        if (rootRef.current === r)
          setDirs((d) => ({ ...d, [dir]: { entries: list.entries, more: !!(list as { more?: boolean }).more } }));
      })
      .catch((e) => {
        if (rootRef.current !== r) return;
        // A folder inside that is gone just closes; the folder itself says what's wrong.
        if (dir && quiet) {
          setDirs((d) => {
            const n = { ...d };
            delete n[dir];
            return n;
          });
          setExpanded((s) => {
            const n = new Set(s);
            n.delete(dir);
            return n;
          });
        } else setDirs((d) => ({ ...d, [dir]: { entries: quiet ? d[dir]?.entries : undefined, error: friendly(e) } }));
      });
  }, []);
  useEffect(() => {
    setDirs({});
    setRecent({});
    pending.current.clear();
    const open = root ? kept.get<string[]>(`code-open:${root}`, []).slice(0, 200) : [];
    setExpanded(new Set(open));
    if (root) {
      load("");
      for (const d of open) load(d, true);
    }
  }, [root, load]);
  const keep = (s: Set<string>) => {
    if (rootRef.current) kept.set(`code-open:${rootRef.current}`, [...s]);
    return s;
  };
  const toggle = useCallback(
    (dir: string, open?: boolean) => {
      setExpanded((s) => {
        const want = open ?? !s.has(dir);
        if (want === s.has(dir)) return s;
        const n = new Set(s);
        if (want) n.add(dir);
        else n.delete(dir);
        return keep(n);
      });
      if ((open ?? true) && !dirsRef.current[dir]?.entries) load(dir);
    },
    [load],
  );
  /** Opens every folder above a path, so its row is there to see. */
  const reveal = useCallback(
    (path: string) => {
      const ups = parentsOf(path);
      setExpanded((s) => (ups.every((u) => s.has(u)) ? s : keep(new Set([...s, ...ups]))));
      for (const u of ups) if (!dirsRef.current[u]) load(u, true);
    },
    [load],
  );
  const collapseAll = useCallback(() => setExpanded(keep(new Set())), []);
  const refresh = useCallback(() => {
    for (const d of Object.keys(dirsRef.current)) load(d, true);
    if (!dirsRef.current[""]) load("");
  }, [load]);
  /** Something changed on disk: the folder it's in is listed again (soon, and once for many changes), and it lights up. */
  const changed = useCallback(
    (path: string, kind: "add" | "change" | "remove", dir: boolean) => {
      if (kind !== "change" || dir) pending.current.add(dirName(path));
      if (kind === "remove") {
        setDirs((d) => {
          const hit = Object.keys(d).filter((k) => k && under(k, path));
          if (!hit.length) return d;
          const n = { ...d };
          for (const k of hit) delete n[k];
          return n;
        });
        setExpanded((s) =>
          [...s].some((k) => under(k, path)) ? keep(new Set([...s].filter((k) => !under(k, path)))) : s,
        );
      } else {
        const n = ++stamp.current;
        setRecent((r) => ({ ...r, [path]: n }));
        window.setTimeout(
          () =>
            setRecent((r) => {
              if (r[path] !== n) return r;
              const next = { ...r };
              delete next[path];
              return next;
            }),
          1800,
        );
      }
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        const todo = [...pending.current];
        pending.current.clear();
        for (const d of todo) if (dirsRef.current[d]) load(d, true);
      }, 90);
    },
    [load],
  );
  return { dirs, expanded, recent, load, toggle, reveal, collapseAll, refresh, changed };
}
export type Tree = ReturnType<typeof useTree>;
