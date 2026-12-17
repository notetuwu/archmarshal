// The layout tree's basics: a new pane, the panes and tabs in it, which is in front, and changing every pane at once
// (tidied afterwards: empty panes go, a split of one is its child).
import type { Group, Node, Space, Tab } from "./types";

export const EMPTY: Space = { root: null, focus: "" };
let made = 0;
export const newId = () => `g${Date.now().toString(36)}${made++}`;
export const pane = (tabs: Tab[], active: string | null = tabs[0]?.path ?? null): Group => ({
  kind: "pane",
  id: newId(),
  tabs,
  active,
});
export const panes = (n: Node | null): Group[] => (!n ? [] : n.kind === "pane" ? [n] : n.kids.flatMap(panes));
export const groupsOf = (s: Space) => panes(s.root);
export const tabsOf = (s: Space) => groupsOf(s).flatMap((g) => g.tabs);
export const groupOf = (s: Space, path: string) => groupsOf(s).find((g) => g.tabs.some((t) => t.path === path));
export const focusedOf = (s: Space) => groupsOf(s).find((g) => g.id === s.focus) || groupsOf(s)[0];
/** The file the person is in: the chosen tab of the pane they were in last. */
export const activeOf = (s: Space) => focusedOf(s)?.active ?? null;

/** A node with every pane put through `fn`; panes without tabs go, a split with one child left is that child, and a
 *  split inside a split of the same direction becomes part of it. */
function rebuild(n: Node, fn: (g: Group) => Group): Node | null {
  if (n.kind === "pane") {
    const g = fn(n);
    return g.tabs.length ? g : null;
  }
  const kids: Node[] = [],
    sizes: number[] = [];
  n.kids.forEach((k, i) => {
    const next = rebuild(k, fn),
      size = n.sizes[i] || 1;
    if (!next) return;
    if (next.kind === "split" && next.dir === n.dir) {
      const sum = next.sizes.reduce((a, b) => a + b, 0) || 1;
      next.kids.forEach((kk, j) => {
        kids.push(kk);
        sizes.push((size * next.sizes[j]) / sum);
      });
    } else {
      kids.push(next);
      sizes.push(size);
    }
  });
  return !kids.length ? null : kids.length === 1 ? kids[0] : { ...n, kids, sizes };
}
export function tidy(root: Node | null, focus: string, fn: (g: Group) => Group = (g) => g): Space {
  const next = root ? rebuild(root, fn) : null,
    all = panes(next);
  return { root: next, focus: all.some((g) => g.id === focus) ? focus : all[0]?.id || "" };
}
export const mapGroups = (s: Space, fn: (g: Group) => Group): Space => tidy(s.root, s.focus, fn);
export const mapTabs = (s: Space, fn: (t: Tab) => Tab): Space => mapGroups(s, (g) => ({ ...g, tabs: g.tabs.map(fn) }));
