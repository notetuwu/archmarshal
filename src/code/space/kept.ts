// The layout as it's kept in the browser from one visit to the next, and read back (checked) from there.
import type { Node, Space, Tab } from "./types";
import { newId, pane, tidy } from "./tree";

/** The layout as it's kept from one visit to the next: the tree, with each pane's files by path. */
export type Kept = { tabs: string[]; active: string | null } | { dir: "row" | "column"; sizes: number[]; kids: Kept[] };
/** A tab as it's kept: a file's path; a browser tab's key with its address behind a space. */
const word = (t: Tab) => (t.web ? `${t.path} ${t.web.path}` : t.path);
const tabOf = (w: string): Tab => {
  const m = /^(web:site:\w+) (.*)$/.exec(w);
  return m ? { path: m[1], web: { path: m[2], site: true } } : { path: w };
};
export const keptOf = (n: Node | null): Kept | null => {
  if (!n) return null;
  if (n.kind === "pane") {
    const own = n.tabs.filter((t) => !t.at && (!t.web || t.web.site));
    const front = own.find((t) => t.path === n.active) || own[0];
    return front ? { tabs: own.map(word), active: word(front) } : null;
  }
  const kids: Kept[] = [],
    sizes: number[] = [];
  n.kids.forEach((k, i) => {
    const kk = keptOf(k);
    if (kk) {
      kids.push(kk);
      sizes.push(n.sizes[i] || 1);
    }
  });
  return !kids.length ? null : kids.length === 1 ? kids[0] : { dir: n.dir, sizes, kids };
};
/** The layout that was kept, checked (it comes from the browser's storage): at most `room` files in all. */
export function fromKept(k: unknown, room = 20): Space {
  let left = room;
  const build = (v: unknown, depth: number): Node | null => {
    const o = v as { tabs?: unknown; active?: unknown; dir?: unknown; sizes?: unknown; kids?: unknown };
    if (!o || typeof o !== "object" || depth > 8) return null;
    if (Array.isArray(o.tabs)) {
      const paths = [...new Set(o.tabs.filter((p): p is string => typeof p === "string"))].slice(0, Math.max(0, left));
      left -= paths.length;
      return paths.length
        ? pane(paths.map(tabOf), tabOf(paths.includes(o.active as string) ? (o.active as string) : paths[0]).path)
        : null;
    }
    if (!Array.isArray(o.kids)) return null;
    const kids: Node[] = [],
      sizes: number[] = [];
    o.kids.forEach((kid, i) => {
      const n = build(kid, depth + 1);
      if (n) {
        kids.push(n);
        const size = Number((o.sizes as number[] | undefined)?.[i]);
        sizes.push(size > 0 && Number.isFinite(size) ? size : 1);
      }
    });
    return !kids.length
      ? null
      : kids.length === 1
        ? kids[0]
        : { kind: "split", id: newId(), dir: o.dir === "column" ? "column" : "row", kids, sizes };
  };
  const root = build(k, 0);
  // (A file is open in one pane only.)
  const seen = new Set<string>();
  return tidy(root, "", (g) => {
    const tabs = g.tabs.filter((t) => !seen.has(t.path) && !!seen.add(t.path));
    return { ...g, tabs, active: tabs.some((t) => t.path === g.active) ? g.active : (tabs[0]?.path ?? null) };
  });
}
