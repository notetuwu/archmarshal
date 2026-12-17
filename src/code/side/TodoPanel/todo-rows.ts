// The To-dos tab's rows: the problems by file, then the to-dos as a tree by folder and file, or grouped by kind.
// Pure: what's listed and what's folded in, the rows out.
import type { TFunction } from "i18next";
import { collator } from "../../../i18n/format";
import type { SideProps } from "../types";
import { KINDS, MAIN } from "./todo-kinds";
import type { Dir, Item, Row } from "./todo-types";

export function buildRows({
  todos,
  problems,
  passes,
  byKind,
  isOpen,
  roots,
  t,
}: {
  todos: Item[];
  problems: Item[];
  passes: (i: Item) => boolean;
  byKind: boolean;
  isOpen: (id: string) => boolean;
  roots: SideProps["roots"];
  t: TFunction<"codeTools">;
}): Row[] {
  const rows: Row[] = [];
  const several = roots.length > 1;
  const sorted = (list: Item[]) => list.sort((a, b) => a.line - b.line || a.col - b.col);
  const perFile = (list: Item[]) => {
    const m = new Map<string, Item[]>();
    for (const i of list) {
      const l = m.get(i.path);
      if (l) l.push(i);
      else m.set(i.path, [i]);
    }
    return [...m].sort((a, b) => collator().compare(a[0], b[0]));
  };
  // (Two problems can be at the same place: the second and later get a number, so each row has a name of its own.)
  const ids = new Set<string>();
  const items = (list: Item[], depth: number, where: boolean, pre: string) => {
    for (const item of sorted(list)) {
      let id = `${pre}${item.path}:${item.line}:${item.col}`;
      for (let n = 2; ids.has(id); n++) id = `${pre}${item.path}:${item.line}:${item.col}#${n}`;
      ids.add(id);
      rows.push({ t: "item", id, depth, item, where });
    }
  };

  // The problems, by file.
  const probs = problems.filter(passes);
  if (probs.length) {
    rows.push({ t: "sec", id: "s:problems", name: t("todo.problems"), n: probs.length, open: isOpen("s:problems") });
    if (isOpen("s:problems"))
      for (const [path, list] of perFile(probs)) {
        const id = `pf:${path}`;
        rows.push({ t: "file", id, depth: 0, path, n: list.length, open: isOpen(id) });
        if (isOpen(id)) items(list, 1, false, "p:");
      }
  }
  const list = todos.filter(passes);
  if (!list.length) return rows;
  if (probs.length)
    rows.push({ t: "sec", id: "s:todos", name: t("todo.todos"), n: list.length, open: isOpen("s:todos") });
  if (probs.length && !isOpen("s:todos")) return rows;

  if (byKind) {
    for (const k of KINDS) {
      const mine = list.filter((i) => i.kind === k.id);
      if (!mine.length) continue;
      const id = `k:${k.id}`;
      rows.push({ t: "kind", id, depth: 0, kind: k.id, n: mine.length, open: isOpen(id) });
      if (isOpen(id)) for (const [, l] of perFile(mine)) items(l, 1, true, "k:");
    }
    return rows;
  }
  // By file: folders, then files, then their to-dos. A folder with nothing but one folder in it shares its row.
  const top: Dir = { name: "", id: "d:", dirs: new Map(), files: [], n: 0 };
  for (const [path, l] of perFile(list)) {
    const r = several ? roots.find((x) => x.prefix && path.startsWith(x.prefix)) : undefined;
    const parts = (
      several ? (r ? `${r.prefix.slice(0, -1)}/${path.slice(r.prefix.length)}` : `${MAIN}/${path}`) : path
    ).split("/");
    let dir = top;
    dir.n += l.length;
    for (const name of parts.slice(0, -1)) {
      let d = dir.dirs.get(name);
      if (!d) dir.dirs.set(name, (d = { name, id: `${dir.id}${name}/`, dirs: new Map(), files: [], n: 0 }));
      d.n += l.length;
      dir = d;
    }
    dir.files.push({ path, items: l });
  }
  const label = (d: Dir) =>
    several && d.id.split("/").length === 2
      ? d.name === MAIN
        ? roots.find((x) => !x.prefix)?.name || t("todo.thisFolder")
        : roots.find((x) => x.prefix === `${d.name}/`)?.name || d.name
      : d.name;
  const walk = (dir: Dir, depth: number) => {
    for (let d of [...dir.dirs.values()].sort((a, b) => collator().compare(label(a), label(b)))) {
      let name = label(d);
      const rootRow = several && depth === 0;
      while (!rootRow && !d.files.length && d.dirs.size === 1) {
        d = [...d.dirs.values()][0];
        name += `/${d.name}`;
      }
      // (Its path as the view names it: the main folder's mark taken off; the main folder itself is "".)
      const path = d.id.slice(2, -1).replace(new RegExp(`^${MAIN}/?`), "");
      rows.push({
        t: "dir",
        id: d.id,
        depth,
        name,
        title: d.id.slice(2, -1).replace(MAIN, roots.find((x) => !x.prefix)?.name || ""),
        path,
        n: d.n,
        open: isOpen(d.id),
      });
      if (isOpen(d.id)) walk(d, depth + 1);
    }
    for (const f of dir.files) {
      const id = `f:${f.path}`;
      rows.push({ t: "file", id, depth, path: f.path, n: f.items.length, open: isOpen(id) });
      if (isOpen(id)) items(f.items, depth + 1, false, "t:");
    }
  };
  walk(top, 0);
  return rows;
}
