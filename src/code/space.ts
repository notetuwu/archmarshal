// The open files of code mode, as they're laid out: panes of tabs, tiled as deep as wanted. The layout is a tree: a
// node is a pane (a group of tabs with its own editor) or a split (its children side by side in a row, or one above
// the other in a column, each with its share of the room). A file is open in one pane at a time. Everything here is
// plain data and functions from one layout to the next; CodeSpace.tsx keeps it, EditorGroups.tsx draws it.

/** An open file's tab. `preview`: only being looked at (the next look takes its place); `diff`: showing what changed;
 *  `at`: not the file itself but how a commit left it (read-only, shown against how it was before; `path` is then a
 *  made-up key, and `at.file` the file); `side`: with what the text makes shown beside it (an SVG's picture, Markdown
 *  as it reads; unset: as is usual for the kind of file); `web`: not a file but the folder's pages as a browser would
 *  show them, at `web.path` (`path` is then a made-up key). */
export interface Tab {
  path: string;
  preview?: boolean;
  diff?: boolean;
  side?: boolean;
  at?: { rev: string; short: string; file: string; subject?: string };
  web?: { path: string };
}
export interface Group {
  kind: "pane";
  id: string;
  tabs: Tab[];
  active: string | null;
}
/** `sizes`: each child's share (they're weights: only their proportions count). */
export interface Split {
  kind: "split";
  id: string;
  dir: "row" | "column";
  kids: Node[];
  sizes: number[];
}
export type Node = Group | Split;
/** `focus`: the pane the person was in last (where files open). */
export interface Space {
  root: Node | null;
  focus: string;
}
/** What's known of an open file. Its text is in the editor. */
export interface Doc {
  /** "image": a picture, shown as one; "web": a preview of the folder's pages (nothing is read for it). */
  state: "loading" | "ready" | "error" | "binary" | "big" | "image" | "web";
  /** A number that is new whenever the text in the editor changed (what's shown beside it is made again). */
  rev?: number;
  /** A picture's width and height, once it has loaded. */
  dims?: { w: number; h: number };
  error?: string;
  mtime: number;
  size: number;
  lang: string;
  dirty: boolean;
  saving?: boolean;
  readOnly?: boolean;
  /** What it's compared with for "Changes": as git last committed it, when it differs (or, for a commit's file, as it was before). */
  head?: string;
  /** It changed on disk while there are changes here that aren't saved: what's on disk now. */
  stale?: { text: string; mtime: number; head?: string };
  /** Saving found it changed on disk. */
  conflict?: boolean;
  /** It was deleted on disk. */
  gone?: boolean;
}
export type Edge = "left" | "right" | "up" | "down";
/** Where a tab is moved to: into a pane (at a place among its tabs), or to a pane of its own at an edge of one
 *  (`of: ""`: at that edge of the whole editor area). */
export type Target = { group: string; index?: number } | { edge: Edge; of: string };

export const EMPTY: Space = { root: null, focus: "" };
let made = 0;
export const newId = () => `g${Date.now().toString(36)}${made++}`;
export const pane = (tabs: Tab[], active: string | null = tabs[0]?.path ?? null): Group => ({
  kind: "pane",
  id: newId(),
  tabs,
  active,
});
const panes = (n: Node | null): Group[] => (!n ? [] : n.kind === "pane" ? [n] : n.kids.flatMap(panes));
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
function tidy(root: Node | null, focus: string, fn: (g: Group) => Group = (g) => g): Space {
  const next = root ? rebuild(root, fn) : null,
    all = panes(next);
  return { root: next, focus: all.some((g) => g.id === focus) ? focus : all[0]?.id || "" };
}
export const mapGroups = (s: Space, fn: (g: Group) => Group): Space => tidy(s.root, s.focus, fn);
export const mapTabs = (s: Space, fn: (t: Tab) => Tab): Space => mapGroups(s, (g) => ({ ...g, tabs: g.tabs.map(fn) }));

/** Goes to a file's tab. `focus`: and the person is in that pane now. */
export function activate(s: Space, path: string, focus = true): Space {
  const g = groupOf(s, path);
  if (!g) return s;
  return { ...mapGroups(s, (x) => (x.id === g.id ? { ...x, active: path } : x)), focus: focus ? g.id : s.focus };
}
/** A new tab in a pane (the focused one unless said), in place of the tab that is only being looked at when the new
 *  one is a look too (`busy`: tabs not to replace, as they have unsaved changes). */
export function addTab(
  s: Space,
  tab: Tab,
  o: { group?: string; busy?: (path: string) => boolean; focus?: boolean } = {},
): Space {
  const g = groupsOf(s).find((x) => x.id === o.group) || focusedOf(s);
  if (!g) {
    const first = pane([tab]);
    return { root: first, focus: first.id };
  }
  const look = tab.preview ? g.tabs.findIndex((t) => t.preview && !o.busy?.(t.path)) : -1;
  const tabs = look >= 0 ? g.tabs.map((t, i) => (i === look ? tab : t)) : [...g.tabs, tab];
  return {
    ...mapGroups(s, (x) => (x.id === g.id ? { ...x, tabs, active: tab.path } : x)),
    focus: o.focus === false ? s.focus || g.id : g.id,
  };
}
const without = (g: Group, path: string, backTo?: string | null): Group => {
  const i = g.tabs.findIndex((t) => t.path === path);
  if (i < 0) return g;
  const tabs = g.tabs.filter((t) => t.path !== path);
  return {
    ...g,
    tabs,
    active:
      g.active !== path
        ? g.active
        : backTo && tabs.some((t) => t.path === backTo)
          ? backTo
          : ((g.tabs[i + 1] || g.tabs[i - 1])?.path ?? null),
  };
};
/** Takes a tab away; its pane goes to the tab beside it (or to `backTo`), and goes itself when it was the last. */
export const removeTab = (s: Space, path: string, backTo?: string | null): Space =>
  mapGroups(s, (g) => without(g, path, backTo));
/** Takes away every tab of a pane but one. */
export const keepOnly = (s: Space, path: string, keep: (t: Tab) => boolean): Space =>
  mapGroups(s, (g) =>
    g.tabs.some((t) => t.path === path)
      ? { ...g, tabs: g.tabs.filter((t) => t.path === path || keep(t)), active: path }
      : g,
  );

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

/** The layout as it's kept from one visit to the next: the tree, with each pane's files by path. */
export type Kept = { tabs: string[]; active: string | null } | { dir: "row" | "column"; sizes: number[]; kids: Kept[] };
export const keptOf = (n: Node | null): Kept | null => {
  if (!n) return null;
  if (n.kind === "pane") {
    const own = n.tabs.filter((t) => !t.at && !t.web).map((t) => t.path);
    return own.length ? { tabs: own, active: own.includes(n.active || "") ? n.active : own[0] } : null;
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
        ? pane(
            paths.map((path) => ({ path })),
            paths.includes(o.active as string) ? (o.active as string) : paths[0],
          )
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
