// The To-dos tab of the code view's side bar: what's left to do in the folder, as the Todo Tree extension lists it.
// At the top the problems the language servers found in the open files; under them every TODO, FIXME, BUG, HACK, XXX
// and NOTE in a comment and every "[ ]" and "[x]" box (in Markdown and in comments), as a tree by file or grouped by
// kind. A click goes to the line; a click on a box ticks it in the file: in the editor when the file is open there,
// else on disk. The server (server/code/todos.ts) reads through the folders and sends the lines that could be a
// to-do; what they are is decided here (todo-scan.ts), and for a file that's open the editor's text counts, not the
// disk's, so the list follows what's typed. A folder or a file can be ignored from its right-click menu: what's in it
// is left out of the list, the counts and the badge (remembered per folder, in the browser) and listed under
// "Ignored" at the bottom, where it's brought back.
import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  Bandage,
  Bug,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  CircleDashed,
  CircleX,
  Copy,
  CornerDownRight,
  EyeOff,
  Flag,
  Folder,
  FolderOpen,
  Hammer,
  Info,
  ListTree,
  LoaderCircle,
  Lock,
  RefreshCw,
  Search,
  SquareCheckBig,
  Tags,
  SquareDashed,
  StickyNote,
  TriangleAlert,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { post } from "../../api";
import { collator, formatNumber } from "../../i18n/format";
import { baseName, dirName, fileKind, kept } from "../files";
import { scanLine, scanText, type Kind as TodoKind } from "./todo-scan";
import type { SideProps } from "./types";

type Kind = TodoKind | "error" | "warning" | "info";
interface Item {
  /** The file, as the view names it. */
  path: string;
  line: number;
  col: number;
  endCol: number;
  kind: Kind;
  text: string;
  /** The line as it was read (a box is only ticked on disk while the line still is this). */
  src?: string;
}
/** What the server found in one folder. */
interface Found {
  files: { path: string; lines: [number, string][] }[];
  known: string[];
  scanned: number;
  more: boolean;
}
interface Disk {
  byPath: Map<string, Item[]>;
  known: Set<string>;
  scanned: number;
  more: boolean;
}

/** The kinds, in the order they're listed: the problems first. `open`: it counts as something still to do. `name`,
 *  `group` (its heading when grouped by kind) and `count` (a plural) are keys of the codeTools texts. */
const KINDS: {
  id: Kind;
  name: string;
  group: string;
  count: string;
  Icon: LucideIcon;
  problem?: boolean;
  open?: boolean;
}[] = [
  {
    id: "error",
    name: "todo.kind.error",
    group: "todo.group.error",
    count: "todo.count.error",
    Icon: CircleX,
    problem: true,
  },
  {
    id: "warning",
    name: "todo.kind.warning",
    group: "todo.group.warning",
    count: "todo.count.warning",
    Icon: TriangleAlert,
    problem: true,
  },
  { id: "info", name: "todo.kind.info", group: "todo.group.info", count: "todo.count.info", Icon: Info, problem: true },
  {
    id: "fixme",
    name: "todo.kind.fixme",
    group: "todo.group.fixme",
    count: "todo.count.fixme",
    Icon: Hammer,
    open: true,
  },
  { id: "bug", name: "todo.kind.bug", group: "todo.group.bug", count: "todo.count.bug", Icon: Bug, open: true },
  {
    id: "todo",
    name: "todo.kind.todo",
    group: "todo.group.todo",
    count: "todo.count.todo",
    Icon: CircleDashed,
    open: true,
  },
  { id: "hack", name: "todo.kind.hack", group: "todo.group.hack", count: "todo.count.hack", Icon: Bandage, open: true },
  { id: "xxx", name: "todo.kind.xxx", group: "todo.group.xxx", count: "todo.count.xxx", Icon: Flag, open: true },
  {
    id: "open",
    name: "todo.kind.open",
    group: "todo.group.open",
    count: "todo.count.open",
    Icon: SquareDashed,
    open: true,
  },
  { id: "note", name: "todo.kind.note", group: "todo.group.note", count: "todo.count.note", Icon: StickyNote },
  { id: "done", name: "todo.kind.done", group: "todo.group.done", count: "todo.count.done", Icon: SquareCheckBig },
];
const KIND = Object.fromEntries(KINDS.map((k) => [k.id, k])) as Record<Kind, (typeof KINDS)[number]>;
/** More rows than this aren't drawn (the field narrows them down). */
const MAX_ROWS = 1500;
/** The plural key for "3 items" (a key of the codeTools texts). */
const ITEMS = "todo.items";
/** The main folder's place in the tree when the view has several folders (no file's name starts like this). */
const MAIN = "\u0001";

/** A row of the list, as drawn and as the arrow keys go through them. */
type Row =
  | { t: "sec"; id: string; name: string; n: number; open: boolean }
  | { t: "dir"; id: string; depth: number; name: string; title: string; path: string; n: number; open: boolean }
  | { t: "file"; id: string; depth: number; path: string; n: number; open: boolean }
  | { t: "kind"; id: string; depth: number; kind: Kind; n: number; open: boolean }
  | { t: "item"; id: string; depth: number; item: Item; where: boolean };

/** A folder or file left out (as the view names it; a folder's path has no "/" at its end). */
interface Ignored {
  path: string;
  dir: boolean;
}
/** What a right click (or the menu key) was on. */
interface Menu {
  x: number;
  y: number;
  path: string;
  dir: boolean;
  item?: Item;
  keys: boolean;
}

interface Dir {
  name: string;
  id: string;
  dirs: Map<string, Dir>;
  files: { path: string; items: Item[] }[];
  n: number;
}

/** The code view calls a tab as a plain function, so the tab itself is a component of its own under it. */
export function TodoPanel(props: SideProps) {
  return <Todos {...props} />;
}

function Todos({ root, roots, active, open, editors, say, changeN, shown, hidden, badge }: SideProps) {
  const { t } = useTranslation("codeTools");
  /** "3 items", "1 FIXME": a count with its word (`key`: a plural key). */
  const count = (n: number, key: string) => t(key, { count: n, n: formatNumber(n) });
  const [disk, setDisk] = useState<Disk | null>(null);
  const [state, setState] = useState<{ busy: boolean; error: string }>({ busy: true, error: "" });
  /** The open files' to-dos, from the editor's text (which is kept to see when it changed). */
  const [live, setLive] = useState<Map<string, { text: string; items: Item[] }>>(new Map());
  const [allProblems, setProblems] = useState<Item[]>([]);
  const [query, setQuery] = useState("");
  const [byKind, setByKind] = useState(() => kept.get<string>("code-todo-group", "file") === "kind");
  const [off, setOff] = useState<Kind[]>(() => {
    const v = kept.get<unknown>("code-todo-off", []);
    return Array.isArray(v) ? v.filter((k): k is Kind => typeof k === "string" && k in KIND) : [];
  });
  const [folded, setFolded] = useState<Set<string>>(new Set());
  /** What's folded while the field filters (everything is open again when its words change). */
  const [foldedQ, setFoldedQ] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState("");
  const listEl = useRef<HTMLDivElement>(null),
    findEl = useRef<HTMLInputElement>(null),
    menuEl = useRef<HTMLDivElement>(null);
  // What's ignored, remembered for the view's main folder.
  const ignoreKey = `code-todo-ignored:${root.replace(/[\\/]+$/, "").toLowerCase()}`;
  const readIgnored = (key: string): Ignored[] => {
    const v = kept.get<unknown>(key, []);
    return Array.isArray(v)
      ? v.filter((x): x is Ignored => !!x && typeof x.path === "string" && !!x.path && typeof x.dir === "boolean")
      : [];
  };
  const [ignored, setIgnored] = useState<Ignored[]>(() => readIgnored(ignoreKey));
  const ignoredFor = useRef(ignoreKey);
  if (ignoredFor.current !== ignoreKey) {
    ignoredFor.current = ignoreKey;
    setIgnored(readIgnored(ignoreKey));
  }
  const keepIgnored = (list: Ignored[]) => {
    setIgnored(list);
    kept.set(ignoreKey, list);
  };
  const [ignoredOpen, setIgnoredOpen] = useState(() => kept.get<boolean>("code-todo-ignored-open", false) === true);
  const [menu, setMenu] = useState<Menu | null>(null);
  const now = useRef({ roots, editors, say, badge, disk, live });
  now.current = { roots, editors, say, badge, disk, live };

  /** Which folder a file of the view is in, and its path there. */
  const where = useCallback((path: string) => {
    const r =
      now.current.roots.find((x) => x.prefix && path.startsWith(x.prefix)) || now.current.roots.find((x) => !x.prefix);
    return r ? { root: r.path, rel: path.slice(r.prefix.length) } : null;
  }, []);

  // ---- Reading through the folders: when the tab is first shown, and again a moment after files changed. While
  // another tab is shown it still looks, but takes its time: the count on the tab's icon is seen exactly then. ----
  const rootsKey = roots.map((r) => `${r.prefix}\n${r.path}`).join("\n\n");
  const [openKey, setOpenKey] = useState(() => (editors?.paths() ?? []).join("\n"));
  const scanN = useRef(0),
    stale = useRef(true),
    last = useRef("");
  const scan = useCallback(async () => {
    const n = ++scanN.current,
      { roots, editors } = now.current;
    stale.current = false;
    setState((s) => ({ ...s, busy: true }));
    try {
      const openNow = editors?.paths() ?? [];
      const parts = await Promise.all(
        roots.map((r) =>
          post<Found>("/api/code/x/todos", {
            root: r.path,
            open: openNow
              .filter((p) =>
                r.prefix ? p.startsWith(r.prefix) : !roots.some((x) => x.prefix && p.startsWith(x.prefix)),
              )
              .map((p) => p.slice(r.prefix.length)),
          }).then((f) => ({ r, f })),
        ),
      );
      if (n !== scanN.current) return;
      const next: Disk = { byPath: new Map(), known: new Set(), scanned: 0, more: false };
      for (const { r, f } of parts) {
        next.scanned += f.scanned;
        next.more ||= f.more;
        for (const p of f.known) next.known.add(r.prefix + p);
        for (const file of f.files) {
          const path = r.prefix + file.path,
            items: Item[] = [];
          for (const [line, src] of file.lines) {
            const x = scanLine(path, src);
            if (x) items.push({ ...x, path, line, src });
          }
          if (items.length) next.byPath.set(path, items);
        }
      }
      setDisk(next);
      setState({ busy: false, error: "" });
    } catch (e) {
      if (n === scanN.current) {
        const m = (e as Error).message || "";
        setState({
          busy: false,
          error: !m || /failed to fetch|networkerror|load failed/i.test(m) ? t("ask.noServer") : m,
        });
      }
    }
  }, []);
  useEffect(() => {
    const key = `${rootsKey}\n\n${changeN}\n\n${openKey}`;
    if (key !== last.current) {
      last.current = key;
      stale.current = true;
    }
    if (!stale.current || !rootsKey) return;
    const timer = window.setTimeout(scan, !disk ? 0 : shown ? 250 : 1500);
    return () => clearTimeout(timer);
    // (`disk` only says whether this is the first look, which doesn't wait.)
  }, [shown, rootsKey, changeN, openKey, scan]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- The open files, as they're typed in, and the language servers' problems: looked at twice a second while
  // shown, every few seconds while not (for the count on the tab) ----
  const problemsKey = useRef("");
  const look = useCallback(() => {
    const { editors, disk, live } = now.current;
    const paths = editors?.paths() ?? [];
    setOpenKey(paths.join("\n"));
    if (!editors) return;
    let next: typeof live | null = null;
    for (const path of paths) {
      if (!disk || (!disk.known.has(path) && !disk.byPath.has(path))) continue;
      const text = editors.docText(path);
      if (text == null || live.get(path)?.text === text) continue;
      next ||= new Map(live);
      next.set(path, { text, items: scanText(path, text).map((x) => ({ ...x, path })) });
    }
    for (const path of live.keys())
      if (!paths.includes(path) || (disk && !disk.known.has(path) && !disk.byPath.has(path))) {
        next ||= new Map(live);
        next.delete(path);
      }
    if (next) {
      now.current.live = next;
      setLive(next);
    }
    // (The language servers' problems have a tab of their own, Problems: none are listed here any more.)
    const list: ReturnType<typeof editors.problems> = [],
      key = list.map((p) => `${p.path}:${p.line}:${p.col}:${p.severity}:${p.message}`).join("\n");
    if (key !== problemsKey.current) {
      problemsKey.current = key;
      setProblems(
        list.map((p) => ({
          path: p.path,
          line: p.line,
          col: p.col,
          endCol: p.endCol,
          kind: p.severity === "hint" ? "info" : p.severity,
          text: p.message.split("\n")[0] + (p.source ? ` (${p.source})` : ""),
        })),
      );
    }
  }, []);
  useEffect(() => {
    look();
    const timer = window.setInterval(look, shown ? 500 : 3000);
    return () => clearInterval(timer);
  }, [shown, look, disk, editors]);

  // ---- What's listed: every file's to-dos (the editor's for an open one), then what the field and the switches leave ----
  const everything = useMemo(() => {
    const out: Item[] = [];
    if (disk) for (const [path, items] of disk.byPath) if (!live.has(path)) out.push(...items);
    for (const x of live.values()) out.push(...x.items);
    return out;
  }, [disk, live]);
  /** The ignored entry a file is left out by, if any. */
  const ignoredBy = useCallback(
    (path: string) => ignored.find((x) => (x.dir ? path.startsWith(`${x.path}/`) : path === x.path)),
    [ignored],
  );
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
  useEffect(() => {
    if (disk) now.current.badge(left);
  }, [left, disk]);

  const q = query.trim().toLowerCase();
  const passes = useCallback(
    (i: Item) =>
      !off.includes(i.kind) &&
      (!q ||
        i.text.toLowerCase().includes(q) ||
        i.path.toLowerCase().includes(q) ||
        t(KIND[i.kind].name).toLowerCase().includes(q)),
    [off, q, t],
  );
  const rows = useMemo(() => {
    const rows: Row[] = [],
      isOpen = (id: string) => !(q ? foldedQ : folded).has(id);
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
  }, [todos, problems, passes, byKind, folded, foldedQ, q, roots, t]);
  const drawn = rows.length > MAX_ROWS ? rows.slice(0, MAX_ROWS) : rows;

  // ---- What a click does ----
  useEffect(() => setFoldedQ(new Set()), [q]);
  const fold = (id: string, to?: boolean) =>
    (q ? setFoldedQ : setFolded)((f) => {
      const n = new Set(f),
        isOpen = !f.has(id);
      if (to ?? !isOpen) n.delete(id);
      else n.add(id);
      return n;
    });
  const go = (i: Item) => open(i.path, { line: i.line, col: i.col });
  /** Ticks or unticks a box: in the editor when the file is open there, else in the file on disk. */
  const tick = useCallback(
    async (i: Item) => {
      const { editors, say } = now.current,
        done = i.kind === "open",
        mark = done ? "x" : " ";
      const text = editors?.docText(i.path);
      if (editors && text != null) {
        let start = 0;
        for (let n = 1; n < i.line && start >= 0; n++) start = text.indexOf("\n", start) + 1 || -1;
        if (start < 0 || text[start + i.col - 1] !== "[" || text[start + i.col + 1] !== "]") {
          look();
          return;
        }
        if (!editors.edit(i.path, [{ from: start + i.col, to: start + i.col + 1, insert: mark }]))
          say(t("todo.readOnly", { file: baseName(i.path) }));
        look();
        return;
      }
      const at = where(i.path);
      if (!at) return;
      // (Shown as done at once; the folder's change brings the real state a moment later.)
      const flip = (kind: "open" | "done") =>
        setDisk((d) => {
          if (!d) return d;
          const l = d.byPath.get(i.path);
          if (!l) return d;
          const byPath = new Map(d.byPath);
          byPath.set(
            i.path,
            l.map((x) =>
              x.line === i.line && x.col === i.col
                ? {
                    ...x,
                    kind,
                    src: x.src ? x.src.slice(0, x.col) + (kind === "done" ? "x" : " ") + x.src.slice(x.col + 1) : x.src,
                  }
                : x,
            ),
          );
          return { ...d, byPath };
        });
      flip(done ? "done" : "open");
      try {
        await post("/api/code/x/todos/tick", {
          root: at.root,
          path: at.rel,
          line: i.line,
          col: i.col,
          done,
          expect: i.src,
        });
      } catch (e) {
        flip(done ? "open" : "done");
        say(
          done
            ? t("todo.tickError", { file: baseName(i.path), error: (e as Error).message })
            : t("todo.untickError", { file: baseName(i.path), error: (e as Error).message }),
        );
        void scan();
      }
    },
    [look, scan, where, t],
  );
  const isBox = (i: Item) => i.kind === "open" || i.kind === "done";

  const toggleKind = (k: Kind) =>
    setOff((o) => {
      const n = o.includes(k) ? o.filter((x) => x !== k) : [...o, k];
      kept.set("code-todo-off", n);
      return n;
    });
  const folds = rows.filter((r): r is Extract<Row, { open: boolean }> => "open" in r && r.t !== "sec");
  const allFolded = folds.length > 0 && folds.every((r) => !r.open);
  const foldAll = () =>
    (q ? setFoldedQ : setFolded)((f) => {
      if (allFolded) return new Set([...f].filter((id) => id.startsWith("s:")));
      const n = new Set(f);
      if (byKind) for (const k of KINDS) n.add(`k:${k.id}`);
      else {
        for (const p of new Set(todos.map((i) => i.path))) n.add(`f:${p}`);
      }
      for (const p of new Set(problems.map((i) => i.path))) n.add(`pf:${p}`);
      return n;
    });

  // ---- The right-click menu: go there, ignore it, copy its path ----
  const openMenu = (
    e: { preventDefault(): void; stopPropagation(): void; clientX?: number; clientY?: number },
    r: Row,
    keys = false,
  ) => {
    let path: string, dir: boolean, item: Item | undefined;
    if (r.t === "dir") {
      path = r.path;
      dir = true;
    } else if (r.t === "file") {
      path = r.path;
      dir = false;
    } else if (r.t === "item") {
      path = r.item.path;
      dir = false;
      item = r.item;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    setSel(r.id);
    let x = e.clientX ?? 0,
      y = e.clientY ?? 0;
    if (keys) {
      const b = listEl.current?.querySelector(".cs-row.sel")?.getBoundingClientRect();
      if (b) {
        x = b.left + 24;
        y = b.bottom;
      }
    }
    setMenu({
      x: Math.max(4, Math.min(x, window.innerWidth - 224)),
      y: Math.max(4, Math.min(y, window.innerHeight - 190)),
      path,
      dir,
      item,
      keys,
    });
  };
  const closeMenu = (back = true) => {
    setMenu(null);
    if (back) listEl.current?.focus({ preventScroll: true });
  };
  // It closes on a click elsewhere, Escape, or when the window loses the pointer; opened from the keyboard, the
  // keyboard is in it.
  useEffect(() => {
    if (!menu) return;
    if (menu.keys) menuEl.current?.querySelector<HTMLButtonElement>(".menu-item")?.focus();
    const down = (ev: MouseEvent) => {
      if (!(ev.target as HTMLElement).closest?.(".td-ctx")) setMenu(null);
    };
    const esc = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        setMenu(null);
        if (menuEl.current?.contains(document.activeElement)) listEl.current?.focus({ preventScroll: true });
      }
    };
    const gone = () => setMenu(null);
    document.addEventListener("mousedown", down, true);
    document.addEventListener("keydown", esc, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", down, true);
      document.removeEventListener("keydown", esc, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [menu]);
  const menuKeys = (e: KeyboardEvent) => {
    const items = [...(menuEl.current?.querySelectorAll<HTMLButtonElement>(".menu-item") ?? [])],
      at = items.indexOf(document.activeElement as HTMLButtonElement);
    const to = (i: number) => items[(i + items.length) % items.length]?.focus();
    if (e.key === "Tab") closeMenu();
    else if (e.key === "ArrowDown") to(at + 1);
    else if (e.key === "ArrowUp") to(at < 0 ? -1 : at - 1);
    else if (e.key === "Home") to(0);
    else if (e.key === "End") to(-1);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  /** A path in full, as the computer writes it. */
  const fullPath = (path: string) => {
    const at = placeOf(path);
    if (!at) return path;
    const win = at.root.includes("\\"),
      base = at.root.replace(/[\\/]+$/, "");
    return at.rel ? `${base}${win ? "\\" : "/"}${win ? at.rel.replace(/\//g, "\\") : at.rel}` : base;
  };
  /** Which folder a file or folder is in, and its path there ("" for a folder of the view itself). */
  const placeOf = (path: string) => {
    const at = where(`${path}/`);
    return at && { root: at.root, rel: at.rel.slice(0, -1) };
  };
  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => say(t("stats.copyError")));
  };
  const inFolder = (path: string) => placeOf(path)?.rel || path;
  const ignore = (path: string, dir: boolean) => {
    // (What's in a folder that's ignored now goes with it: the folder's entry is enough.)
    keepIgnored(
      [...ignored.filter((x) => x.path !== path && !x.path.startsWith(`${path}/`)), { path, dir }].sort((a, b) =>
        collator().compare(a.path, b.path),
      ),
    );
  };
  const menuItem = (Icon: LucideIcon, label: string, run: () => void, hint = "") => (
    <button
      type="button"
      role="menuitem"
      className="menu-item"
      onClick={() => {
        closeMenu(menu?.keys ?? false);
        run();
      }}
    >
      <Icon />
      <span className="grow">{label}</span>
      {hint && <span className="cap">{hint}</span>}
    </button>
  );

  // ---- The keyboard: arrows through the rows, Enter goes there or folds, Space ticks a box ----
  useEffect(() => {
    if (sel) listEl.current?.querySelector(".cs-row.sel, .td-sec.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const keys = (e: KeyboardEvent) => {
    const list = drawn,
      at = list.findIndex((r) => r.id === sel),
      row = list[at];
    const to = (i: number) => {
      const r = list[Math.max(0, Math.min(list.length - 1, i))];
      if (r) setSel(r.id);
    };
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case "ArrowDown":
        to(at + 1);
        break;
      case "ArrowUp":
        if (at <= 0) {
          findEl.current?.focus();
          setSel("");
        } else to(at - 1);
        break;
      case "Home":
        to(0);
        break;
      case "End":
        to(list.length - 1);
        break;
      case "PageDown":
        to(at + 12);
        break;
      case "PageUp":
        to(at - 12);
        break;
      case "ArrowRight":
        if (row && "open" in row) {
          if (row.open) to(at + 1);
          else fold(row.id, true);
        }
        break;
      case "ArrowLeft":
        if (row && "open" in row && row.open) fold(row.id, false);
        else if (row) {
          const depth = "depth" in row ? row.depth : 0;
          for (let i = at - 1; i >= 0; i--) {
            const r = list[i];
            if ("open" in r && (r.t === "sec" || ("depth" in r && r.depth < depth))) {
              setSel(r.id);
              break;
            }
          }
        }
        break;
      case "Enter":
        if (row?.t === "item") go(row.item);
        else if (row) fold(row.id);
        break;
      case " ":
        if (row?.t === "item") {
          if (isBox(row.item)) void tick(row.item);
          else go(row.item);
        } else if (row) fold(row.id);
        break;
      case "ContextMenu":
        if (row) openMenu(e, row, true);
        break;
      case "F10":
        if (e.shiftKey && row) openMenu(e, row, true);
        else return;
        break;
      default:
        return;
    }
    e.preventDefault();
  };

  // ---- Drawing ----
  const guides = (depth: number) => Array.from({ length: depth }, (_, i) => <i key={i} className="cs-guide" />);
  const draw = (r: Row): ReactNode => {
    const on = r.id === sel ? " sel" : "";
    switch (r.t) {
      case "sec":
        return (
          <div
            key={r.id}
            role="treeitem"
            aria-expanded={r.open}
            className={`td-sec${on}`}
            title={r.open ? t("git.group.collapseTip") : t("git.group.expandTip")}
            onClick={() => {
              setSel(r.id);
              fold(r.id);
            }}
          >
            <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
            <span>{r.name}</span>
            <b>{formatNumber(r.n)}</b>
          </div>
        );
      case "dir":
        return (
          <div
            key={r.id}
            role="treeitem"
            aria-expanded={r.open}
            className={`cs-row${on}`}
            title={`${r.title}\n${count(r.n, ITEMS)}${r.path ? `\n${t("todo.ignoreHint")}` : ""}`}
            onClick={() => {
              setSel(r.id);
              fold(r.id);
            }}
            onContextMenu={(e) => openMenu(e, r)}
          >
            {guides(r.depth)}
            <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
            <Folder className="cs-ico dir" />
            <span className="cs-label">{r.name}</span>
            <b className="td-n">{formatNumber(r.n)}</b>
          </div>
        );
      case "file": {
        const { Icon, tint } = fileKind(r.path),
          dir = dirName(r.path),
          flat = r.id.startsWith("pf:");
        return (
          <div
            key={r.id}
            role="treeitem"
            aria-expanded={r.open}
            className={`cs-row${r.path === active ? " on" : ""}${on}`}
            title={`${r.path}\n${count(r.n, ITEMS)}\n${t("todo.ignoreHint")}`}
            onClick={() => {
              setSel(r.id);
              fold(r.id);
            }}
            onContextMenu={(e) => openMenu(e, r)}
          >
            {guides(r.depth)}
            <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
            <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
            <span className="cs-label">
              {baseName(r.path)}
              {flat && dir && <small> {dir}</small>}
            </span>
            {hidden?.(r.path) && (
              <span className="cs-lock" title={t("problems.hiddenTip")}>
                <Lock />
              </span>
            )}
            <b className="td-n">{formatNumber(r.n)}</b>
          </div>
        );
      }
      case "kind": {
        const k = KIND[r.kind];
        return (
          <div
            key={r.id}
            role="treeitem"
            aria-expanded={r.open}
            className={`cs-row${on}`}
            title={count(r.n, k.count)}
            onClick={() => {
              setSel(r.id);
              fold(r.id);
            }}
          >
            <ChevronRight className={`cs-chev${r.open ? " open" : ""}`} />
            <k.Icon className={`cs-ico td-k-${k.id}`} />
            <span className="cs-label">{t(k.group)}</span>
            <b className="td-n">{formatNumber(r.n)}</b>
          </div>
        );
      }
      case "item": {
        const i = r.item,
          k = KIND[i.kind],
          box = isBox(i);
        return (
          <div
            key={r.id}
            role="treeitem"
            className={`cs-row td-item${i.kind === "done" ? " done" : ""}${on}`}
            title={`${i.path}:${i.line}\n${t(k.name)}${i.text ? `: ${i.text}` : ""}`}
            onClick={() => {
              setSel(r.id);
              go(i);
            }}
            onContextMenu={(e) => openMenu(e, r)}
          >
            {guides(r.depth)}
            {box ? (
              <input
                type="checkbox"
                className="td-box"
                tabIndex={-1}
                checked={i.kind === "done"}
                aria-label={i.kind === "done" ? t("todo.untick") : t("todo.tick")}
                title={i.kind === "done" ? t("todo.untick") : t("todo.tick")}
                onClick={(e) => e.stopPropagation()}
                onChange={() => {
                  setSel(r.id);
                  void tick(i);
                }}
              />
            ) : (
              <k.Icon className={`cs-ico td-k-${k.id}`} />
            )}
            <span className="cs-label">{i.text || <em>{t(k.name)}</em>}</span>
            <small>{r.where ? `${baseName(i.path)}:${i.line}` : i.line}</small>
          </div>
        );
      }
    }
  };

  const kinds = KINDS.filter((k) => counts[k.id]);
  const nothing = !todos.length && !problems.length;
  const allIgnored = nothing && (everything.length > 0 || allProblems.length > 0);
  const leftOutN = [...leftOut.values()].reduce((a, b) => a + b, 0);
  return (
    <>
      <div className="td-top">
        <div className="cs-find">
          <Search />
          <input
            ref={findEl}
            value={query}
            spellCheck={false}
            placeholder={t("todo.filterPlaceholder")}
            aria-label={t("todo.filterPlaceholder")}
            title={t("todo.filterTip")}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              } else if (e.key === "ArrowDown" || e.key === "Enter") {
                e.preventDefault();
                const r = drawn[0];
                if (r) {
                  setSel(r.id);
                  listEl.current?.focus();
                }
              }
            }}
          />
          {query && (
            <button
              type="button"
              className="icon-btn"
              title={t("problems.clearTip")}
              onClick={() => {
                setQuery("");
                findEl.current?.focus();
              }}
            >
              <X />
            </button>
          )}
        </div>
        <button
          type="button"
          className={`icon-btn${byKind ? " on" : ""}`}
          aria-pressed={byKind}
          title={byKind ? t("todo.byFileTip") : t("todo.byKindTip")}
          onClick={() => {
            setByKind(!byKind);
            kept.set("code-todo-group", byKind ? "file" : "kind");
          }}
        >
          {byKind ? <Tags /> : <ListTree />}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!folds.length}
          title={allFolded ? t("problems.expandAllTip") : t("problems.collapseAllTip")}
          onClick={foldAll}
        >
          {allFolded ? <ChevronsUpDown /> : <ChevronsDownUp />}
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={state.busy}
          title={state.busy ? t("todo.scanning") : t("todo.rescanTip")}
          onClick={() => void scan()}
        >
          {state.busy ? <LoaderCircle className="spin" /> : <RefreshCw />}
        </button>
      </div>
      {kinds.length > 0 && (
        <div className="td-kinds" role="group" aria-label={t("todo.kindsAria")}>
          {kinds.map((k) => {
            const isOff = off.includes(k.id),
              n = counts[k.id];
            return (
              <button
                type="button"
                key={k.id}
                className={`td-kind${isOff ? "" : " on"}`}
                aria-pressed={!isOff}
                title={`${count(n, k.count)}${isOff ? ` · ${t("todo.hidden")}` : ""}`}
                onClick={() => toggleKind(k.id)}
              >
                <k.Icon className={`td-k-${k.id}`} />
                <span>{n > 999 ? "999+" : n}</span>
              </button>
            );
          })}
        </div>
      )}
      {state.error && (
        <div className="cs-note warn">
          <TriangleAlert />
          <span>{t("todo.scanError", { error: state.error })}</span>
          <button type="button" className="link-btn" onClick={() => void scan()}>
            {t("common:actions.tryAgain")}
          </button>
        </div>
      )}
      {!disk && !state.error ? (
        <div className="cs-note">
          <LoaderCircle className="spin" />
          <span>{t("todo.scanning")}</span>
        </div>
      ) : nothing && !state.error ? (
        <div className="cs-note">
          <span>{allIgnored ? t("todo.onlyIgnored") : t("todo.empty")}</span>
        </div>
      ) : !drawn.length && !nothing ? (
        <div className="cs-note">
          <span>{q ? t("todo.noMatch", { query: query.trim() }) : t("todo.allHidden")}</span>
        </div>
      ) : (
        <div
          ref={listEl}
          className="cs-tree td-tree"
          role="tree"
          tabIndex={0}
          aria-label={t("todo.todos")}
          onKeyDown={keys}
          onClick={() => listEl.current?.focus({ preventScroll: true })}
          onFocus={(e) => {
            if (!sel && drawn[0] && e.target === e.currentTarget && e.currentTarget.matches(":focus-visible"))
              setSel(drawn[0].id);
          }}
        >
          {drawn.map(draw)}
          {rows.length > MAX_ROWS && (
            <div className="cs-row note">
              <span className="cs-label">
                {t("problems.moreRows", { count: rows.length - MAX_ROWS, n: formatNumber(rows.length - MAX_ROWS) })}
              </span>
            </div>
          )}
          {disk?.more && (
            <div className="cs-row note">
              <span className="cs-label">{t("todo.more")}</span>
            </div>
          )}
        </div>
      )}
      {(!disk && !state.error) || nothing || !drawn.length ? <div className="td-fill" /> : null}
      {ignored.length > 0 && (
        <div className={`cs-sec td-ignored${ignoredOpen ? " open" : ""}`}>
          <div className="td-ignored-head">
            <button
              type="button"
              className="cs-sec-head"
              aria-expanded={ignoredOpen}
              title={ignoredOpen ? t("git.group.collapseTip") : t("git.group.expandTip")}
              onClick={() => {
                setIgnoredOpen(!ignoredOpen);
                kept.set("code-todo-ignored-open", !ignoredOpen);
              }}
            >
              <ChevronRight className={`cs-chev${ignoredOpen ? " open" : ""}`} />
              <span>{t("todo.ignored")}</span>
              <small>{leftOutN ? count(leftOutN, "todo.leftOut") : ""}</small>
              <b>{ignored.length}</b>
            </button>
            {ignoredOpen && (
              <button
                type="button"
                className="icon-btn"
                title={t("todo.restoreAllTip")}
                onClick={() => keepIgnored([])}
              >
                <Undo2 />
              </button>
            )}
          </div>
          {ignoredOpen && (
            <div className="cs-sec-body" role="list" aria-label={t("todo.ignored")}>
              {ignored.map((x) => {
                const { Icon, tint } = x.dir ? { Icon: Folder, tint: "" } : fileKind(x.path),
                  n = leftOut.get(x.path) || 0;
                // (A folder of the view itself goes by its name.)
                const name = roots.find((r) => r.prefix && r.prefix === `${x.path}/`)?.name || baseName(x.path);
                return (
                  <div
                    key={x.path}
                    role="listitem"
                    className="cs-row td-ign"
                    title={`${x.path}${x.dir ? "/" : ""}\n${n ? count(n, "todo.leftOut") : t("todo.nothingIgnored")}`}
                  >
                    <Icon className={`cs-ico${x.dir ? " dir" : tint ? ` t-${tint}` : ""}`} />
                    <span className="cs-label">
                      {name}
                      {dirName(x.path) && <small> {dirName(x.path)}</small>}
                    </span>
                    {n > 0 && <b className="td-n">{formatNumber(n)}</b>}
                    <button
                      type="button"
                      className="icon-btn"
                      title={t("todo.restoreTip")}
                      aria-label={t("todo.restoreAria", { path: x.path })}
                      onClick={() => keepIgnored(ignored.filter((y) => y !== x))}
                    >
                      <Undo2 />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {menu &&
        createPortal(
          <div
            ref={menuEl}
            className="menu cs-ctx td-ctx"
            style={{ left: menu.x, top: menu.y }}
            role="menu"
            aria-label={baseName(menu.path) || t("todo.thisFolder")}
            onKeyDown={menuKeys}
            onContextMenu={(e) => e.preventDefault()}
          >
            {menu.item && menuItem(CornerDownRight, t("todo.goToLine"), () => go(menu.item!), "Enter")}
            {menu.item &&
              isBox(menu.item) &&
              menuItem(
                menu.item.kind === "done" ? SquareDashed : SquareCheckBig,
                menu.item.kind === "done" ? t("todo.untick") : t("todo.tick"),
                () => void tick(menu.item!),
                "Space",
              )}
            {!menu.dir && !menu.item && menuItem(FolderOpen, t("git.group.openTip"), () => open(menu.path))}
            {menu.path &&
              menuItem(EyeOff, menu.dir ? t("todo.ignoreFolder") : t("todo.ignoreFile"), () =>
                ignore(menu.path, menu.dir),
              )}
            <hr />
            {menuItem(Copy, t("todo.copyPath"), () => copy(fullPath(menu.path)))}
            {placeOf(menu.path)?.rel && menuItem(Copy, t("todo.copyRelativePath"), () => copy(inFolder(menu.path)))}
          </div>,
          document.body,
        )}
    </>
  );
}
