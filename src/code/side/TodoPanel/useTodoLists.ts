// The To-dos tab's lists: every file's to-dos (the editor's for an open one), less what's ignored, with how many
// each ignored entry leaves out and how many of each kind there are.
import { useMemo } from "react";
import { KIND } from "./todo-kinds";
import type { Disk, Ignored, Item, Kind } from "./todo-types";

export function useTodoLists(
  disk: Disk | null,
  live: Map<string, { text: string; items: Item[] }>,
  allProblems: Item[],
  ignored: Ignored[],
  ignoredBy: (path: string) => Ignored | undefined,
) {
  const everything = useMemo(() => {
    const out: Item[] = [];
    if (disk) for (const [path, items] of disk.byPath) if (!live.has(path)) out.push(...items);
    for (const x of live.values()) out.push(...x.items);
    return out;
  }, [disk, live]);
  const todos = useMemo(
    () => (ignored.length ? everything.filter((i) => !ignoredBy(i.path)) : everything),
    [everything, ignored, ignoredBy],
  );
  const problems = useMemo(
    () => (ignored.length ? allProblems.filter((i) => !ignoredBy(i.path)) : allProblems),
    [allProblems, ignored, ignoredBy],
  );
  /** How many to-dos and problems each ignored entry leaves out. */
  const leftOut = useMemo(() => {
    const m = new Map<string, number>();
    if (ignored.length)
      for (const i of [...everything, ...allProblems]) {
        const x = ignoredBy(i.path);
        if (x) m.set(x.path, (m.get(x.path) || 0) + 1);
      }
    return m;
  }, [everything, allProblems, ignored, ignoredBy]);
  const counts = useMemo(() => {
    const c = {} as Record<Kind, number>;
    for (const i of todos) c[i.kind] = (c[i.kind] || 0) + 1;
    for (const i of problems) c[i.kind] = (c[i.kind] || 0) + 1;
    return c;
  }, [todos, problems]);
  const left = useMemo(() => todos.reduce((n, i) => n + (KIND[i.kind].open ? 1 : 0), 0), [todos]);
  return { everything, todos, problems, leftOut, counts, left };
}
