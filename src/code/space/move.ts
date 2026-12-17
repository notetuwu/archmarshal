// Moving a tab to another pane or to a pane of its own at an edge, and sharing a split's room anew.
import type { Edge, Group, Node, Space, Tab, Target } from "./types";
import { groupOf, groupsOf, mapGroups, newId, pane, tidy } from "./tree";
import { activate, without } from "./tabs";

/** A node with `fresh` put at an edge of the pane `of`: beside it in the split it's in when that runs the same way,
 *  else in a new split in its place. */
function splitAt(n: Node, of: string, edge: Edge, fresh: Group): Node {
  const dir = edge === "left" || edge === "right" ? "row" : "column",
    first = edge === "left" || edge === "up";
  if (n.kind === "pane")
    return n.id !== of ? n : { kind: "split", id: newId(), dir, kids: first ? [fresh, n] : [n, fresh], sizes: [1, 1] };
  const i = n.kids.findIndex((k) => k.kind === "pane" && k.id === of);
  if (i >= 0 && n.dir === dir) {
    const half = (n.sizes[i] || 1) / 2,
      kids = [...n.kids],
      sizes = [...n.sizes];
    kids.splice(first ? i : i + 1, 0, fresh);
    sizes.splice(i, 1, half, half);
    return { ...n, kids, sizes };
  }
  return { ...n, kids: n.kids.map((k) => splitAt(k, of, edge, fresh)) };
}
/** Whether a tab can get a pane of its own at an edge of a pane: not when it is that pane's only tab. */
export const canSplit = (s: Space, path: string, of: string) => {
  const g = groupOf(s, path);
  return !!g && !(g.id === of && g.tabs.length < 2) && !(of === "" && groupsOf(s).length < 2 && g.tabs.length < 2);
};
/** Moves a tab: into a pane (at a place among its tabs), or to a pane of its own at an edge of one, or of the whole. */
export function moveTab(s: Space, path: string, to: Target): Space {
  const from = groupOf(s, path),
    tab = from?.tabs.find((t) => t.path === path);
  if (!from || !tab || !s.root) return s;
  const moved: Tab = { ...tab, preview: false };
  if ("edge" in to) {
    if (!canSplit(s, path, to.of)) return activate(s, path);
    const fresh = pane([moved]),
      dir = to.edge === "left" || to.edge === "right" ? "row" : "column",
      first = to.edge === "left" || to.edge === "up";
    // (The tab leaves its pane first, but the pane stays until the new one has its place, so "beside it" still means something.)
    const out = keepEmpty(s.root, (g) => without(g, path));
    const root: Node = to.of
      ? splitAt(out, to.of, to.edge, fresh)
      : out.kind === "split" && out.dir === dir
        ? {
            ...out,
            kids: first ? [fresh, ...out.kids] : [...out.kids, fresh],
            sizes: (() => {
              const sum = out.sizes.reduce((a, b) => a + b, 0) || 1,
                mine = sum / out.kids.length;
              return first ? [mine, ...out.sizes] : [...out.sizes, mine];
            })(),
          }
        : {
            kind: "split",
            id: newId(),
            dir,
            kids: first ? [fresh, out] : [out, fresh],
            sizes: first ? [1, 2] : [2, 1],
          };
    return tidy(root, fresh.id);
  }
  if (!groupsOf(s).some((g) => g.id === to.group)) return s;
  if (from.id === to.group) {
    // Within its own pane: to another place among the tabs.
    const index = to.index ?? from.tabs.length,
      at = from.tabs.indexOf(tab),
      rest = from.tabs.filter((t) => t !== tab);
    rest.splice(index > at ? index - 1 : index, 0, tab);
    return { ...mapGroups(s, (g) => (g.id === from.id ? { ...g, tabs: rest, active: path } : g)), focus: from.id };
  }
  return tidy(s.root, to.group, (g) => {
    if (g.id === from.id) return without(g, path);
    if (g.id !== to.group) return g;
    const tabs = [...g.tabs];
    tabs.splice(to.index ?? tabs.length, 0, moved);
    return { ...g, tabs, active: path };
  });
}
const keepEmpty = (n: Node, fn: (g: Group) => Group): Node =>
  n.kind === "pane" ? fn(n) : { ...n, kids: n.kids.map((k) => keepEmpty(k, fn)) };
/** The boundary after a split's child `i` is dragged to `at` (0 to 1 along the split): the two children beside it share
 *  their room anew. */
export function resize(s: Space, splitId: string, i: number, at: number): Space {
  const walk = (n: Node): Node => {
    if (n.kind === "pane") return n;
    if (n.id !== splitId) return { ...n, kids: n.kids.map(walk) };
    const sum = n.sizes.reduce((a, b) => a + b, 0) || 1,
      before = n.sizes.slice(0, i).reduce((a, b) => a + b, 0),
      pair = n.sizes[i] + n.sizes[i + 1];
    if (!(pair > 0)) return n;
    const min = Math.min(pair / 2, sum * 0.08),
      mine = Math.max(min, Math.min(pair - min, at * sum - before));
    return { ...n, sizes: n.sizes.map((v, k) => (k === i ? mine : k === i + 1 ? pair - mine : v)) };
  };
  return s.root ? { ...s, root: walk(s.root) } : s;
}
/** The boundary after a split's child `i`: its two neighbours share their room evenly again. */
export const evenOut = (s: Space, splitId: string, i: number): Space => {
  const walk = (n: Node): Node =>
    n.kind === "pane"
      ? n
      : n.id !== splitId
        ? { ...n, kids: n.kids.map(walk) }
        : { ...n, sizes: n.sizes.map((v, k) => (k === i || k === i + 1 ? (n.sizes[i] + n.sizes[i + 1]) / 2 : v)) };
  return s.root ? { ...s, root: walk(s.root) } : s;
};
