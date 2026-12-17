// The folder's files as a tree, in code mode's side bar: folders open one at a time as they're clicked (each asked for
// when first opened), the keyboard walks it, a right-click or the buttons above it make, rename and delete, and it
// keeps up with the disk (what just changed lights up for a moment; the file being worked on has a beating dot).
// Under it, the same files as a flat list to find one by name (the field above the tree, Ctrl+P).
//
// A file or folder is dragged onto a folder (or onto the empty part of the tree: the top folder) to move it there;
// with Ctrl held it's copied. Files dragged in from the computer's file manager are copied in. Ctrl+X, Ctrl+C and
// Ctrl+V do the same from the keyboard. A name that's taken is asked about (replace, or keep both), and what was
// done can be undone from the toast. Copying, replacing and bringing files in go through server/code/move.ts.
import { askConfirm } from "../Ask";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import i18n from "i18next";
import { formatNumber } from "../i18n/format";
import {
  Check,
  ChevronRight,
  ChevronsDownUp,
  ClipboardPaste,
  Copy,
  ExternalLink,
  FileDiff,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  LoaderCircle,
  Lock,
  MessageSquarePlus,
  Pencil,
  RefreshCw,
  Scissors,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import type { TreeEntry } from "../../shared/code";
import {
  baseName,
  deleteEntry,
  dirName,
  fileKind,
  fmtSize,
  friendly,
  fuzzy,
  getTree,
  joinPath,
  kept,
  newEntry,
  parentsOf,
  renameEntry,
  revealInExplorer,
} from "./files";

export type GitMark = "M" | "A" | "D";
export interface TreeDir {
  entries?: TreeEntry[];
  loading?: boolean;
  error?: string;
  /** The listing was cut (a folder with thousands of entries). */ more?: boolean;
}
const under = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`);

// ---- Moving, copying and bringing in ----
/** The kind of data a dragged row carries (its own, so the editor's tabs and the chat's box don't take it). */
const DRAG = "application/x-archmarshal-tree";
/** What's being dragged, for every tree on the page (a drag's data can't be read before it's dropped). */
let dragged: { root: string; path: string; dir: boolean } | null = null;
/** Said to every tree on the page when something left a folder for another one (a move between two folders of a
 *  project): the tree of the folder it left takes it out, and its open tab goes. */
const LEFT = "cs:tree-left";
const left = (root: string, path: string, dir: boolean, back = false) =>
  window.dispatchEvent(new CustomEvent(LEFT, { detail: { root, path, dir, back } }));
/** What's being dragged now (a file dropped on a chat's message box becomes a reference: ../code/chatRef.tsx). */
export const treeDragged = () => dragged;
/** What can be dropped in from outside at once: a file's size, how many, and all of them together. */
const MAX_DROP_FILE = 25 * 1024 * 1024,
  MAX_DROP_FILES = 2000,
  MAX_DROP_ALL = 200 * 1024 * 1024,
  BATCH = 10 * 1024 * 1024;
const moveApi = async <T,>(what: string, body: unknown): Promise<T> => {
  const res = await fetch(`/api/code/x/move/${what}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok)
    throw new Error(
      data?.error ||
        (res.status === 413 ? i18n.t("code:fileTree.drop.tooBigServer") : `${res.status} ${res.statusText}`),
    );
  return data as T;
};
const takenIn = (root: string, dir: string, names: string[]) =>
  moveApi<{ taken: { name: string; free: string }[] }>("check", { root, dir, names }).then((r) => r.taken);
const base64 = (file: File) =>
  new Promise<string>((done, fail) => {
    const r = new FileReader();
    r.onload = () => {
      const s = String(r.result);
      done(s.slice(s.indexOf(",") + 1));
    };
    r.onerror = () => fail(new Error(i18n.t("code:fileTree.drop.readFileError", { name: file.name })));
    r.readAsDataURL(file);
  });
interface Dropped {
  files: { path: string; file: File }[];
  dirs: string[];
}
/** The handles of what was dropped from outside (folders too, where the browser gives them). Must be asked for while
 *  the drop is still happening; `filesOf` then reads them. */
function grab(dt: DataTransfer): { entries: any[]; plain: File[] } {
  const entries: any[] = [];
  for (const it of [...dt.items]) {
    if (it.kind !== "file") continue;
    const en = (it as any).webkitGetAsEntry?.();
    if (en) entries.push(en);
  }
  return { entries, plain: entries.length ? [] : [...dt.files] };
}
async function filesOf(got: { entries: any[]; plain: File[] }): Promise<Dropped> {
  const out: Dropped = { files: got.plain.map((file) => ({ path: file.name, file })), dirs: [] };
  const walk = async (en: any, at: string): Promise<void> => {
    if (out.files.length > MAX_DROP_FILES) return;
    const path = joinPath(at, en.name);
    if (en.isFile) {
      out.files.push({ path, file: await new Promise<File>((ok, no) => en.file(ok, no)) });
      return;
    }
    out.dirs.push(path);
    const reader = en.createReader();
    // (A folder's entries come a hundred at a time, until an empty answer.)
    for (;;) {
      const some: any[] = await new Promise((ok, no) => reader.readEntries(ok, no));
      if (!some.length) break;
      for (const s of some) await walk(s, path);
    }
  };
  for (const en of got.entries) await walk(en, "");
  return out;
}
type Taken = "replace" | "both";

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

interface Props {
  root: string;
  tree: Tree;
  /** The file open in the editor, and the one the harness is at (with what it's doing there). */
  active: string | null;
  live?: { path: string; label: string } | null;
  /** Each changed path's state in git, and each folder with something changed in it. */
  git: Map<string, GitMark>;
  gitDirs: Map<string, GitMark>;
  /** `pin`: to stay (a double-click, Enter); else it's a look that the next look replaces. */
  onOpen: (path: string, o: { pin: boolean; diff?: boolean }) => void;
  onRenamed: (from: string, to: string) => void;
  onDeleted: (path: string) => void;
  onError: (message: string) => void;
  /** Whether a file is kept from the model (a project's patterns): it has a small lock. */
  locked?: (path: string) => boolean;
}
type Row =
  | { e: TreeEntry; depth: number }
  | { make: "file" | "folder"; dir: string; depth: number }
  | { note: "loading" | "empty" | "error" | "more"; text?: string; dir: string; depth: number };

export function FileTree({
  root,
  tree,
  active,
  live,
  git,
  gitDirs,
  onOpen,
  onRenamed,
  onDeleted,
  onError,
  locked,
}: Props) {
  const { t } = useTranslation("code");
  const { dirs, expanded } = tree;
  const box = useRef<HTMLDivElement>(null);
  /** The row the keyboard is on. */
  const [sel, setSel] = useState("");
  const [naming, setNaming] = useState("");
  const [making, setMaking] = useState<{ kind: "file" | "folder"; dir: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; e: TreeEntry | null } | null>(null);
  // (What's told after a wait, like an Undo long after its move, goes to the code view's newest handlers: older ones know older tabs.)
  const hands = useRef({ onRenamed, onDeleted, onError });
  hands.current = { onRenamed, onDeleted, onError };

  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (dir: string, depth: number) => {
      if (making && making.dir === dir) out.push({ make: making.kind, dir, depth });
      const d = dirs[dir];
      if (!d?.entries) {
        if (dir) out.push(d?.error ? { note: "error", text: d.error, dir, depth } : { note: "loading", dir, depth });
        return;
      }
      if (!d.entries.length && dir && !(making && making.dir === dir)) out.push({ note: "empty", dir, depth });
      for (const e of d.entries) {
        out.push({ e, depth });
        if (e.dir && expanded.has(e.path)) walk(e.path, depth + 1);
      }
      if (d.more) out.push({ note: "more", dir, depth });
    };
    walk("", 0);
    return out;
  }, [dirs, expanded, making]);
  const entries = useMemo(() => rows.flatMap((r) => ("e" in r ? [r.e] : [])), [rows]);
  const freshDirs = useMemo(() => {
    const m = new Map<string, number>();
    for (const [p, n] of Object.entries(tree.recent))
      for (const u of parentsOf(p)) m.set(u, Math.max(n, m.get(u) || 0));
    return m;
  }, [tree.recent]);
  const liveDirs = useMemo(() => new Set(live ? parentsOf(live.path) : []), [live]);
  /** A path's state in git: its own, or "new" when a folder above it is new as a whole. */
  const markOf = (e: TreeEntry): GitMark | undefined =>
    git.get(e.path) ||
    (e.dir ? gitDirs.get(e.path) : undefined) ||
    (parentsOf(e.path).some((u) => git.get(u) === "A") ? "A" : undefined) ||
    (git.size || gitDirs.size ? undefined : e.git);

  // The open file's row is there to see: the folders above it open, and it's scrolled to.
  useEffect(() => {
    if (active) {
      tree.reveal(active);
      setSel(active);
    }
  }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const rowEl = (path: string) => box.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);
  const shown = active && rows.some((r) => "e" in r && r.e.path === active);
  useEffect(() => {
    if (active && shown) rowEl(active)?.scrollIntoView({ block: "nearest" });
  }, [active, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // The harness's file too, while it's at it.
  useEffect(() => {
    if (live) tree.reveal(live.path);
  }, [live?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Where something new goes: into the folder the keyboard is on, or beside the file it's on. */
  const homeOf = (e: TreeEntry | null | undefined) => (e ? (e.dir ? e.path : dirName(e.path)) : "");
  const startMaking = (kind: "file" | "folder", near: TreeEntry | null | undefined) => {
    const dir = homeOf(near);
    if (dir) tree.toggle(dir, true);
    setMaking({ kind, dir });
  };
  const make = async (name: string) => {
    const m = making;
    setMaking(null);
    if (!m || !name.trim()) return box.current?.focus();
    const path = joinPath(
      m.dir,
      name
        .trim()
        .replace(/\\/g, "/")
        .replace(/^\/+|\/+$/g, ""),
    );
    try {
      await newEntry(root, path, m.kind === "folder");
      await tree.load(m.dir, true);
      setSel(path);
      if (m.kind === "file") onOpen(path, { pin: true });
      else tree.toggle(path, true);
    } catch (e) {
      onError(
        t(m.kind === "folder" ? "fileTree.newFolder.error" : "fileTree.newFile.error", {
          name: name.trim(),
          error: friendly(e),
        }),
      );
    }
    box.current?.focus();
  };
  const rename = async (e: TreeEntry, name: string) => {
    setNaming("");
    box.current?.focus();
    const to = joinPath(dirName(e.path), name.trim());
    if (!name.trim() || to === e.path) return;
    try {
      await renameEntry(root, e.path, to);
      hands.current.onRenamed(e.path, to);
      await tree.load(dirName(e.path), true);
      setSel(to);
    } catch (err) {
      onError(t("fileTree.rename.error", { name: e.name, error: friendly(err) }));
    }
  };
  const remove = async (e: TreeEntry) => {
    if (
      !(await askConfirm({
        ask: e.dir
          ? t("fileTree.delete.folderConfirm", { name: e.name })
          : t("fileTree.delete.fileConfirm", { name: e.name }),
        ok: t("common:actions.delete"),
        danger: true,
      }))
    )
      return;
    try {
      await deleteEntry(root, e.path);
      hands.current.onDeleted(e.path);
      await tree.load(dirName(e.path), true);
    } catch (err) {
      onError(t("fileTree.delete.error", { name: e.name, error: friendly(err) }));
    }
    box.current?.focus();
  };
  const act = (e: TreeEntry, pin: boolean) => {
    setSel(e.path);
    if (e.dir) tree.toggle(e.path);
    else onOpen(e.path, { pin });
  };

  // ---- Moving and copying: by dragging, or with cut, copy and paste ----
  /** The folder a drop would go into ("": the top one), while something that can go there is dragged over the tree. */
  const [over, setOver] = useState<string | null>(null);
  const [dragging, setDragging] = useState("");
  /** Cut or copied with the keyboard or the menu, waiting to be pasted. */
  const [clip, setClip] = useState<{ path: string; dir: boolean; cut: boolean } | null>(null);
  const [ask, setAsk] = useState<{
    title: string;
    text: string;
    noReplace?: boolean;
    answer: (a: Taken | null) => void;
  } | null>(null);
  const [done, setDone] = useState<{ text: string; n: number; busy?: boolean; undo?: () => Promise<void> } | null>(
    null,
  );
  useEffect(() => {
    setClip(null);
    setAsk(null);
  }, [root]);
  const openDirs = useRef(expanded);
  openDirs.current = expanded;
  const doneN = useRef(0),
    spring = useRef({ dir: "", timer: 0 }),
    glide = useRef({ by: 0, frame: 0, el: null as HTMLElement | null });
  const tell = (text: string, undo?: () => Promise<void>, busy = false) => {
    const n = ++doneN.current;
    setDone({ text, n, undo, busy });
    if (!busy) window.setTimeout(() => setDone((d) => (d?.n === n ? null : d)), 9000);
  };
  /** Something went wrong: said in the code view's note, and an earlier "Moved" goes (the two would lie on each other). */
  const fail = (text: string) => {
    setDone(null);
    hands.current.onError(text);
  };
  const asking = (title: string, text: string, noReplace = false) =>
    new Promise<Taken | null>((answer) => setAsk({ title, text, noReplace, answer }));
  /** "Moved "a.ts" to "src"", in the words for moving or copying, into the top folder or another, under its own name or a new one. */
  const placed = (copy: boolean, name: string, dir: string, as: string | null) => {
    const folder = baseName(dir);
    if (copy)
      return dir
        ? as
          ? t("fileTree.placed.copiedAs", { name, folder, as })
          : t("fileTree.placed.copied", { name, folder })
        : as
          ? t("fileTree.placed.copiedTopAs", { name, as })
          : t("fileTree.placed.copiedTop", { name });
    return dir
      ? as
        ? t("fileTree.placed.movedAs", { name, folder, as })
        : t("fileTree.placed.moved", { name, folder })
      : as
        ? t("fileTree.placed.movedTopAs", { name, as })
        : t("fileTree.placed.movedTop", { name });
  };
  const takenTitle = (name: string, dir: string) =>
    dir ? t("fileTree.taken.title", { name, folder: baseName(dir) }) : t("fileTree.taken.titleTop", { name });
  /** A file or folder is somewhere else now: the open tabs follow, and so do the folders that were open in it. */
  const follow = (from: string, to: string, dir: boolean) => {
    const open = dir ? [...openDirs.current].filter((p) => under(p, from)) : [];
    hands.current.onRenamed(from, to);
    tree.changed(from, "remove", dir);
    tree.changed(to, "add", dir);
    for (const p of open) tree.toggle(to + p.slice(from.length), true);
  };
  /** Moves (or copies) something into one of this folder's folders: something of this folder, or of another one (a
   *  project's other folder, `item.root`). A name that's taken there is asked about. */
  const place = async (item: { path: string; dir: boolean; root?: string }, dir: string, copy: boolean) => {
    const from = item.path,
      name = baseName(from),
      other = item.root && item.root !== root ? item.root : "",
      was = other ? null : dirName(from);
    if (!other && item.dir && under(dir, from))
      return fail(copy ? t("fileTree.place.copyIntoItself") : t("fileTree.place.moveIntoItself"));
    if (!copy && dir === was) return;
    let to = joinPath(dir, name),
      heldId = "";
    try {
      const [hit] = await takenIn(root, dir, [name]);
      if (hit) {
        // (A copy dropped where the thing itself is: a second one beside it, and nothing to ask.)
        // (The folder there holds what's moved: it can't be replaced by its own inside, only kept beside.)
        const inIt = !other && under(from, to);
        const how =
          copy && dir === was
            ? "both"
            : await asking(
                takenTitle(name, dir),
                inIt ? t("fileTree.taken.inItText", { free: hit.free }) : t("fileTree.taken.text", { free: hit.free }),
                inIt,
              );
        if (!how) return;
        if (how === "both") to = joinPath(dir, hit.free);
        else {
          heldId = (await moveApi<{ id: string }>("hold", { root, path: to })).id;
          hands.current.onDeleted(to);
        }
      }
      try {
        if (copy) await moveApi("copy", { root, from, to, ...(other ? { fromRoot: other } : {}) });
        else if (other) await moveApi("move", { root, fromRoot: other, from, to });
        else await renameEntry(root, from, to);
      } catch (e) {
        if (heldId)
          await moveApi("restore", { root, id: heldId }).catch(() => {
            /* it stays kept for a while */
          });
        throw e;
      }
    } catch (e) {
      fail(
        copy
          ? t("fileTree.place.copyError", { name, error: friendly(e) })
          : t("fileTree.place.moveError", { name, error: friendly(e) }),
      );
      tree.load(dir, true);
      return;
    }
    if (copy || other) tree.changed(to, "add", item.dir);
    else follow(from, to, item.dir);
    if (other && !copy) left(other, from, item.dir);
    if (dir) tree.toggle(dir, true);
    await Promise.all([tree.load(dir, true), ...(was === null ? [] : [tree.load(was, true)])]);
    setSel(to);
    tell(placed(copy, name, dir, baseName(to) !== name ? baseName(to) : null), async () => {
      if (copy) {
        await deleteEntry(root, to);
        hands.current.onDeleted(to);
      }
      // (Back to the folder it came from: this tree lets go of it, that one reads the folder it was in again.)
      else if (other) {
        await moveApi("move", { root: other, fromRoot: root, from: to, to: from });
        hands.current.onDeleted(to);
        tree.changed(to, "remove", item.dir);
        left(other, dirName(from), true, true);
      } else {
        await renameEntry(root, to, from);
        follow(to, from, item.dir);
      }
      if (heldId) await moveApi("restore", { root, id: heldId });
      await Promise.all([tree.load(dir, true), ...(was === null ? [] : [tree.load(was, true)])]);
      if (!copy && !other) setSel(from);
    });
  };
  /** Files (and folders) dropped in from the computer's file manager are copied into a folder. */
  const bringIn = async (got: ReturnType<typeof grab>, dir: string) => {
    let all: Dropped;
    try {
      all = await filesOf(got);
    } catch {
      return fail(t("fileTree.drop.readError"));
    }
    if (!all.files.length && !all.dirs.length) return;
    const big = all.files.find((f) => f.file.size > MAX_DROP_FILE),
      total = all.files.reduce((n, f) => n + f.file.size, 0);
    if (all.files.length > MAX_DROP_FILES)
      return fail(t("fileTree.drop.tooMany", { limit: formatNumber(MAX_DROP_FILES) }));
    if (big)
      return fail(
        t("fileTree.drop.tooBigFile", {
          name: big.file.name,
          size: fmtSize(big.file.size),
          limit: fmtSize(MAX_DROP_FILE),
        }),
      );
    if (total > MAX_DROP_ALL)
      return fail(t("fileTree.drop.tooBigAll", { size: fmtSize(total), limit: fmtSize(MAX_DROP_ALL) }));
    const tops = [...new Set([...all.dirs, ...all.files.map((f) => f.path)].map((p) => p.split("/")[0]))];
    const renamed = new Map<string, string>(),
      heldIds: string[] = [];
    const named = (p: string) => {
      const i = p.indexOf("/"),
        top = i < 0 ? p : p.slice(0, i);
      return (renamed.get(top) || top) + (i < 0 ? "" : p.slice(i));
    };
    /** Takes back what was brought in, and puts back what it replaced. */
    const undo = async () => {
      for (const top of tops) {
        const p = joinPath(dir, named(top));
        await deleteEntry(root, p).then(
          () => hands.current.onDeleted(p),
          () => {
            /* it never got there */
          },
        );
      }
      for (const id of heldIds) await moveApi("restore", { root, id });
      await tree.load(dir, true);
    };
    let skipped = 0,
      sending = false;
    try {
      const taken = await takenIn(root, dir, tops);
      if (taken.length) {
        const one = taken.length === 1 ? taken[0] : null;
        const how = await asking(
          one
            ? takenTitle(one.name, dir)
            : dir
              ? t("fileTree.taken.manyTitle", { count: taken.length, folder: baseName(dir) })
              : t("fileTree.taken.manyTitleTop", { count: taken.length }),
          one ? t("fileTree.taken.text", { free: one.free }) : t("fileTree.taken.manyText"),
        );
        if (!how) return;
        for (const tk of taken) {
          if (how === "both") renamed.set(tk.name, tk.free);
          else {
            const p = joinPath(dir, tk.name);
            heldIds.push((await moveApi<{ id: string }>("hold", { root, path: p })).id);
            hands.current.onDeleted(p);
          }
        }
      }
      sending = true;
      tell(t("fileTree.drop.copying", { count: all.files.length }), undefined, true);
      const send = async (dirs: string[], files: { path: string; data: string }[]) => {
        skipped += (await moveApi<{ skipped: string[] }>("upload", { root, dir, dirs, files })).skipped.length;
      };
      for (let i = 0; i < all.dirs.length; i += 400) await send(all.dirs.slice(i, i + 400).map(named), []);
      let batch: { path: string; data: string }[] = [],
        size = 0;
      for (const f of all.files) {
        if (batch.length && (batch.length >= 200 || size + f.file.size > BATCH)) {
          await send([], batch);
          batch = [];
          size = 0;
        }
        batch.push({ path: named(f.path), data: await base64(f.file) });
        size += f.file.size;
      }
      if (batch.length) await send([], batch);
    } catch (e) {
      // (Half of it isn't left lying there: what came is taken back, what was replaced is put back.)
      // (Before sending began, only what was put aside goes back: the names there are still the old things.)
      if (sending)
        await undo().catch(() => {
          /* what's there stays */
        });
      else
        for (const id of heldIds)
          await moveApi("restore", { root, id }).catch(() => {
            /* it stays kept for a while */
          });
      if (!sending && heldIds.length) await tree.load(dir, true);
      setDone(null);
      fail(t("fileTree.drop.error", { error: friendly(e) }));
      return;
    }
    if (dir) tree.toggle(dir, true);
    await tree.load(dir, true);
    const first = joinPath(dir, named(tops[0]));
    setSel(first);
    const n = all.files.length,
      folder = baseName(dir);
    const copied =
      tops.length === 1
        ? placed(true, baseName(first), dir, null)
        : n
          ? dir
            ? t("fileTree.drop.copiedFiles", { count: n, folder })
            : t("fileTree.drop.copiedFilesTop", { count: n })
          : dir
            ? t("fileTree.drop.copiedFolders", { count: all.dirs.length, folder })
            : t("fileTree.drop.copiedFoldersTop", { count: all.dirs.length });
    tell(skipped ? `${copied}. ${t("fileTree.drop.skipped", { count: skipped })}` : copied, undo);
  };
  const takeBack = async () => {
    const d = done;
    if (!d?.undo) return;
    setDone(null);
    try {
      await d.undo();
    } catch (e) {
      fail(t("fileTree.undo.error", { error: friendly(e) }));
      tree.refresh();
    }
  };
  const paste = (near: TreeEntry | null | undefined) => {
    const c = clip;
    if (!c) return;
    if (c.cut) setClip(null);
    place(c, homeOf(near), !c.cut);
  };

  /** The folder under the pointer: a folder's own row, the folder a file's row is in, or the top one beside the rows. */
  const homeAt = (ev: React.DragEvent) =>
    (ev.target as HTMLElement).closest?.<HTMLElement>("[data-home]")?.dataset.home ?? "";
  const stopDrag = () => {
    setOver(null);
    clearTimeout(spring.current.timer);
    spring.current.dir = "";
    glide.current.by = 0;
    cancelAnimationFrame(glide.current.frame);
    glide.current.frame = 0;
  };
  const dragOver = (ev: React.DragEvent) => {
    const own = ev.dataTransfer.types.includes(DRAG),
      files = !own && ev.dataTransfer.types.includes("Files");
    if (!own && !files) return; // (an editor tab, text: not the tree's)
    ev.preventDefault();
    ev.stopPropagation();
    const dir = homeAt(ev),
      copy = files || ev.ctrlKey;
    // (Something of another folder's tree, as of a project's other folder, can go anywhere here.)
    const here = own && dragged && dragged.root === root ? dragged : null;
    const ok = !here || (!(here.dir && under(dir, here.path)) && (copy || dir !== dirName(here.path)));
    ev.dataTransfer.dropEffect = !ok ? "none" : copy ? "copy" : "move";
    const want = ok ? dir : null;
    if (want !== over) setOver(want);
    // A closed folder opens once the pointer has rested on it.
    const row = (ev.target as HTMLElement).closest?.<HTMLElement>("[data-path]"),
      s = spring.current;
    const closed =
      row && row.getAttribute("aria-expanded") === "false" && !(here?.dir && under(row.dataset.path!, here.path))
        ? row.dataset.path!
        : "";
    if (closed !== s.dir) {
      clearTimeout(s.timer);
      s.dir = closed;
      if (closed)
        s.timer = window.setTimeout(() => {
          s.dir = "";
          tree.toggle(closed, true);
        }, 650);
    }
    // Near the top or the bottom of what scrolls, it scrolls (faster the nearer).
    let el: HTMLElement | null = box.current;
    while (el && !(el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)))
      el = el.parentElement;
    const g = glide.current,
      r = el?.getBoundingClientRect(),
      edge = 30;
    g.el = el;
    g.by = !r
      ? 0
      : ev.clientY < r.top + edge
        ? -(2 + (r.top + edge - ev.clientY) / 6)
        : ev.clientY > r.bottom - edge
          ? 2 + (ev.clientY - (r.bottom - edge)) / 6
          : 0;
    if (g.by && !g.frame) {
      let last = performance.now();
      const step = (now: number) => {
        g.frame = 0;
        if (!g.by || !g.el) return;
        g.el.scrollTop += (g.by * Math.min(50, now - last)) / 16;
        last = now;
        g.frame = requestAnimationFrame(step);
      };
      g.frame = requestAnimationFrame(step);
    }
  };
  const drop = (ev: React.DragEvent) => {
    const own = ev.dataTransfer.types.includes(DRAG),
      files = !own && ev.dataTransfer.types.includes("Files");
    if (!own && !files) return;
    ev.preventDefault();
    ev.stopPropagation();
    const dir = homeAt(ev);
    stopDrag();
    if (files) {
      bringIn(grab(ev.dataTransfer), dir);
      return;
    }
    const item = dragged;
    dragged = null;
    setDragging("");
    if (!item) return;
    place(item, dir, ev.ctrlKey);
  };
  // Something of this folder went to another one (or came back from it): it's taken out here, or the folder it came
  // back into is read again.
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ root: string; path: string; dir: boolean; back?: boolean }>).detail;
      if (!d || d.root !== root) return;
      if (d.back) {
        void tree.load(d.path, true);
        return;
      }
      hands.current.onDeleted(d.path);
      tree.changed(d.path, "remove", d.dir);
      void tree.load(dirName(d.path), true);
    };
    window.addEventListener(LEFT, on);
    return () => window.removeEventListener(LEFT, on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root]);
  // A drag that ended without telling (its row went away meanwhile): the pointer moving freely again says it's over.
  useEffect(() => {
    if (!dragging) return;
    const end = () => {
      dragged = null;
      setDragging("");
      stopDrag();
    };
    document.addEventListener("mousemove", end);
    return () => document.removeEventListener("mousemove", end);
  }, [dragging]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      clearTimeout(spring.current.timer);
      cancelAnimationFrame(glide.current.frame);
    },
    [],
  );

  const keys = (ev: React.KeyboardEvent) => {
    if (naming || making || ev.target !== box.current) return;
    const i = entries.findIndex((e) => e.path === sel),
      e = entries[i];
    const to = (k: number) => {
      const n = entries[Math.max(0, Math.min(entries.length - 1, k))];
      if (n) {
        setSel(n.path);
        requestAnimationFrame(() => rowEl(n.path)?.scrollIntoView({ block: "nearest" }));
      }
    };
    const k = ev.key;
    if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && !ev.altKey) {
      const c = k.toLowerCase();
      if ((c === "x" || c === "c") && e) setClip({ path: e.path, dir: e.dir, cut: c === "x" });
      else if (c === "v" && clip) paste(e);
      else return;
      ev.preventDefault();
      return;
    }
    if (k === "Escape" && clip) {
      setClip(null);
      ev.preventDefault();
      return;
    }
    if (k === "ArrowDown") to(i + 1);
    else if (k === "ArrowUp") to(i < 0 ? 0 : i - 1);
    else if (k === "Home") to(0);
    else if (k === "End") to(entries.length - 1);
    else if (k === "ArrowRight" && e) {
      if (e.dir && !expanded.has(e.path)) tree.toggle(e.path, true);
      else if (e.dir) to(i + 1);
    } else if (k === "ArrowLeft" && e) {
      if (e.dir && expanded.has(e.path)) tree.toggle(e.path, false);
      else {
        const up = dirName(e.path);
        if (up) to(entries.findIndex((x) => x.path === up));
      }
    } else if (k === "Enter" && e) act(e, true);
    else if (k === " " && e) act(e, false);
    else if (k === "F2" && e) setNaming(e.path);
    else if (k === "Delete" && e) remove(e);
    else return;
    ev.preventDefault();
  };

  // The right-click menu closes on a click elsewhere, Escape, or when the window loses the pointer.
  useEffect(() => {
    if (!menu) return;
    const close = (ev: Event) => {
      if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !(ev.target as HTMLElement).closest?.(".cs-ctx"))
        setMenu(null);
    };
    const gone = () => setMenu(null);
    document.addEventListener("mousedown", close, true);
    document.addEventListener("keydown", close, true);
    window.addEventListener("blur", gone);
    window.addEventListener("resize", gone);
    return () => {
      document.removeEventListener("mousedown", close, true);
      document.removeEventListener("keydown", close, true);
      window.removeEventListener("blur", gone);
      window.removeEventListener("resize", gone);
    };
  }, [menu]);
  const openMenu = (ev: React.MouseEvent, e: TreeEntry | null) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (e) setSel(e.path);
    setMenu({
      x: Math.min(ev.clientX, window.innerWidth - 224),
      y: Math.min(ev.clientY, window.innerHeight - (e ? 340 : clip ? 140 : 110)),
      e,
    });
  };
  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {
      /* not allowed */
    });
  };
  const reveal = (e: TreeEntry) => {
    revealInExplorer(root, e.path).catch((err) =>
      onError(t("fileTree.reveal.error", { name: e.name, error: friendly(err) })),
    );
  };
  const item = (Icon: typeof Copy, label: string, run: () => void, hint = "") => (
    <button
      type="button"
      className="menu-item"
      onClick={() => {
        setMenu(null);
        run();
      }}
    >
      <Icon />
      <span className="grow">{label}</span>
      {hint && <span className="cap">{hint}</span>}
    </button>
  );

  const top = dirs[""],
    selEntry = entries.find((e) => e.path === sel);
  /** A row inside the folder a drop would go into is tinted with it. */
  const inDrop = (path: string) => (over && under(path, over) ? " drop-in" : "");
  const guides = (depth: number) => Array.from({ length: depth }, (_, i) => <i key={i} className="cs-guide" />);
  const nameBox = (was: string, done: (name: string) => void, cancel: () => void) => (
    <input
      className="cs-name"
      autoFocus
      defaultValue={was}
      spellCheck={false}
      aria-label={t("fileTree.nameAria")}
      onFocus={(e) => {
        const dot = was.lastIndexOf(".");
        e.currentTarget.setSelectionRange(0, dot > 0 ? dot : was.length);
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => done(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          e.currentTarget.value = "";
          cancel();
        }
      }}
    />
  );

  return (
    <>
      <div className="cs-tree-head">
        <span>{t("fileTree.title")}</span>
        <button
          type="button"
          className="icon-btn"
          title={t("fileTree.newFileTip")}
          onClick={() => startMaking("file", selEntry)}
        >
          <FilePlus />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("fileTree.newFolderTip")}
          onClick={() => startMaking("folder", selEntry)}
        >
          <FolderPlus />
        </button>
        <button type="button" className="icon-btn" title={t("common:actions.refresh")} onClick={tree.refresh}>
          <RefreshCw />
        </button>
        <button
          type="button"
          className="icon-btn"
          title={t("fileTree.collapseAllTip")}
          disabled={!expanded.size}
          onClick={tree.collapseAll}
        >
          <ChevronsDownUp />
        </button>
      </div>
      <div
        className={`cs-tree${over === "" ? " drop" : ""}`}
        ref={box}
        tabIndex={0}
        role="tree"
        aria-label={t("fileTree.title")}
        onKeyDown={keys}
        onContextMenu={(e) => openMenu(e, null)}
        onDragOver={dragOver}
        onDrop={drop}
        onDragLeave={(ev) => {
          if (!box.current?.contains(ev.relatedTarget as Node | null)) stopDrag();
        }}
      >
        {!top?.entries && top?.error && (
          <div className="cs-note warn">
            <TriangleAlert />
            <span>{top.error}</span>
            <button type="button" className="link-btn" onClick={() => tree.load("")}>
              {t("common:actions.tryAgain")}
            </button>
          </div>
        )}
        {!top?.entries && !top?.error && (
          <div className="cs-note">
            <LoaderCircle className="spin" />
            <span>{t("fileTree.loading")}</span>
          </div>
        )}
        {top?.entries && !top.entries.length && !making && (
          <div className="cs-note">
            <span>{t("fileTree.emptyFolder")}</span>
          </div>
        )}
        {rows.map((r) => {
          if ("make" in r)
            return (
              <div key={`new:${r.dir}`} data-home={r.dir} className={`cs-row making${inDrop(r.dir)}`}>
                {guides(r.depth)}
                <span className="cs-chev" />
                {r.make === "folder" ? <Folder className="cs-ico dir" /> : <FilePlus className="cs-ico" />}
                {nameBox("", make, () => setMaking(null))}
              </div>
            );
          if ("note" in r)
            return (
              <div
                key={`note:${r.note}:${r.dir}`}
                data-home={r.dir}
                className={`cs-row note${r.note === "error" ? " warn" : ""}${inDrop(r.dir)}`}
              >
                {guides(r.depth)}
                <span className="cs-chev" />
                {r.note === "loading" ? (
                  <>
                    <LoaderCircle className="cs-ico spin" />
                    <span className="cs-label">{t("fileTree.loading")}</span>
                  </>
                ) : (
                  <span className="cs-label">
                    {r.note === "empty"
                      ? t("fileTree.empty")
                      : r.note === "more"
                        ? t("fileTree.more", { count: 2000 })
                        : r.text}
                  </span>
                )}
              </div>
            );
          const { e, depth } = r,
            open = e.dir && expanded.has(e.path),
            mark = markOf(e),
            kind = e.dir ? null : fileKind(e.name);
          const fresh = tree.recent[e.path] || (e.dir && !open ? freshDirs.get(e.path) : 0);
          const beating = live && (live.path === e.path || (e.dir && !open && liveDirs.has(e.path)));
          const Icon = e.dir ? (open ? FolderOpen : Folder) : kind!.Icon;
          return (
            <div
              key={e.path}
              data-path={e.path}
              data-home={e.dir ? e.path : dirName(e.path)}
              role="treeitem"
              draggable={naming !== e.path}
              onDragStart={(ev) => {
                dragged = { root, path: e.path, dir: e.dir };
                ev.dataTransfer.setData(DRAG, e.path);
                ev.dataTransfer.effectAllowed = "copyMove";
                setDragging(e.path);
                setMenu(null);
              }}
              onDragEnd={() => {
                dragged = null;
                setDragging("");
                stopDrag();
              }}
              aria-expanded={e.dir ? !!open : undefined}
              aria-selected={e.path === active}
              className={`cs-row${e.path === active ? " on" : ""}${e.path === sel ? " sel" : ""}${e.ignored ? " ignored" : ""}${mark ? ` git-${mark}` : ""}${dragging === e.path ? " dragging" : ""}${clip?.cut && clip.path === e.path ? " cut" : ""}${over && e.path === over ? " drop" : inDrop(e.path)}`}
              title={e.path}
              onClick={() => {
                box.current?.focus();
                act(e, false);
              }}
              onDoubleClick={() => {
                if (!e.dir) onOpen(e.path, { pin: true });
              }}
              onContextMenu={(ev) => openMenu(ev, e)}
            >
              {fresh ? <span key={fresh} className="cs-fresh" /> : null}
              {guides(depth)}
              {e.dir ? <ChevronRight className={`cs-chev${open ? " open" : ""}`} /> : <span className="cs-chev" />}
              <Icon className={`cs-ico${e.dir ? " dir" : kind!.tint ? ` t-${kind!.tint}` : ""}`} />
              {naming === e.path ? (
                nameBox(
                  e.name,
                  (name) => rename(e, name),
                  () => setNaming(""),
                )
              ) : (
                <span className="cs-label">{e.name}</span>
              )}
              {locked?.(e.path) && (
                <span className="cs-lock" title={t("fileTree.lockedTip")}>
                  <Lock />
                </span>
              )}
              {beating && (
                <span
                  className="cs-beat"
                  title={live!.path === e.path ? live!.label : `${live!.path}\n${live!.label}`}
                />
              )}
              {mark && !e.dir && (
                <b
                  className="cs-git"
                  title={
                    mark === "M"
                      ? t("fileTree.git.modified")
                      : mark === "A"
                        ? t("fileTree.git.added")
                        : t("fileTree.git.deleted")
                  }
                >
                  {mark}
                </b>
              )}
              {mark && e.dir && <span className="cs-git-dot" title={t("fileTree.git.folderChanged")} />}
            </div>
          );
        })}
      </div>
      {menu &&
        createPortal(
          <div className="menu cs-ctx" style={{ left: menu.x, top: menu.y }} role="menu">
            {menu.e &&
              !menu.e.dir &&
              item(FolderOpen, t("fileTree.menu.open"), () => onOpen(menu.e!.path, { pin: true }), "Enter")}
            {menu.e &&
              !menu.e.dir &&
              markOf(menu.e) &&
              item(FileDiff, t("fileTree.menu.changes"), () => onOpen(menu.e!.path, { pin: true, diff: true }))}
            {menu.e &&
              !menu.e.dir &&
              item(MessageSquarePlus, t("fileTree.menu.addToChat"), () =>
                box.current?.dispatchEvent(
                  new CustomEvent("cs:chat-ref", { bubbles: true, detail: { root, path: menu.e!.path } }),
                ),
              )}
            {item(FilePlus, t("fileTree.menu.newFile"), () => startMaking("file", menu.e))}
            {item(FolderPlus, t("fileTree.menu.newFolder"), () => startMaking("folder", menu.e))}
            {menu.e && <hr />}
            {menu.e && item(Pencil, t("fileTree.menu.rename"), () => setNaming(menu.e!.path), "F2")}
            {menu.e && item(Trash2, t("common:actions.delete"), () => remove(menu.e!), "Del")}
            {menu.e && <hr />}
            {menu.e &&
              item(
                Scissors,
                t("fileTree.menu.cut"),
                () => {
                  setClip({ path: menu.e!.path, dir: menu.e!.dir, cut: true });
                  box.current?.focus();
                },
                "Ctrl+X",
              )}
            {menu.e &&
              item(
                Copy,
                t("fileTree.menu.copy"),
                () => {
                  setClip({ path: menu.e!.path, dir: menu.e!.dir, cut: false });
                  box.current?.focus();
                },
                "Ctrl+C",
              )}
            {clip &&
              item(
                ClipboardPaste,
                t("fileTree.menu.paste", { name: baseName(clip.path) }),
                () => paste(menu.e),
                "Ctrl+V",
              )}
            {menu.e && <hr />}
            {menu.e &&
              item(Copy, t("fileTree.menu.copyPath"), () =>
                copy(
                  `${root.replace(/[\\/]+$/, "")}${root.includes("\\") ? "\\" : "/"}${root.includes("\\") ? menu.e!.path.replace(/\//g, "\\") : menu.e!.path}`,
                ),
              )}
            {menu.e && item(Copy, t("fileTree.menu.copyRelativePath"), () => copy(menu.e!.path))}
            {menu.e && item(ExternalLink, t("fileTree.menu.reveal"), () => reveal(menu.e!))}
            {!menu.e && item(RefreshCw, t("common:actions.refresh"), tree.refresh)}
          </div>,
          document.body,
        )}
      {ask &&
        createPortal(
          <TakenDialog
            title={ask.title}
            text={ask.text}
            noReplace={ask.noReplace}
            onAnswer={(a) => {
              setAsk(null);
              ask.answer(a);
              box.current?.focus();
            }}
          />,
          document.body,
        )}
      {done &&
        createPortal(
          <DoneToast
            key={done.n}
            text={done.text}
            busy={done.busy}
            onUndo={done.undo ? takeBack : undefined}
            onClose={() => setDone(null)}
          />,
          document.body,
        )}
    </>
  );
}

/** A name is taken where something is going: replace what's there, keep both, or leave it. */
function TakenDialog({
  title,
  text,
  noReplace,
  onAnswer,
}: {
  title: string;
  text: string;
  noReplace?: boolean;
  onAnswer: (a: Taken | null) => void;
}) {
  const { t } = useTranslation("code");
  const ref = useRef<HTMLDialogElement>(null),
    both = useRef<HTMLButtonElement>(null),
    said = useRef(false);
  const say = (a: Taken | null) => {
    if (said.current) return;
    said.current = true;
    onAnswer(a);
  };
  // (Enter keeps both: the answer that loses nothing.)
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
    both.current?.focus();
  }, []);
  return (
    <dialog
      className="dialog cs-taken"
      ref={ref}
      onClose={() => say(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) say(null);
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.cancelEscTip")} onClick={() => say(null)}>
            <X />
          </button>
        </div>
        <p>{text}</p>
        <div className="dialog-foot">
          <span className="fill" />
          <button type="button" className="btn" onClick={() => say(null)}>
            {t("common:actions.cancel")}
          </button>
          {!noReplace && (
            <button type="button" className="btn" title={t("fileTree.taken.replaceTip")} onClick={() => say("replace")}>
              {t("fileTree.taken.replace")}
            </button>
          )}
          <button type="button" className="btn primary" ref={both} onClick={() => say("both")}>
            {t("fileTree.taken.keepBoth")}
          </button>
        </div>
      </div>
    </dialog>
  );
}

/** "Moved", with a way back: the kit's toast, over whatever is open. */
function DoneToast({
  text,
  busy,
  onUndo,
  onClose,
}: {
  text: string;
  busy?: boolean;
  onUndo?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("code");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      ref.current?.showPopover();
    } catch {
      /* an old browser: it shows as it is */
    }
  }, []);
  return (
    <div className="toasts cs-moved" popover="manual" ref={ref}>
      <div className="toast" role="status">
        {busy ? <LoaderCircle className="spin" /> : <Check />}
        <span>{text}</span>
        {onUndo && (
          <button type="button" className="btn small" onClick={onUndo}>
            <Undo2 /> {t("common:actions.undo")}
          </button>
        )}
        {!busy && (
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        )}
      </div>
    </div>
  );
}

/** Every file of the folder by path, for finding one by name: the tree is walked folder by folder (left-out folders
 *  skipped) the first time it's wanted, and again after files came or went. */
export function useFileIndex(root: string | null, wanted: boolean, version: number) {
  const [files, setFiles] = useState<string[]>([]);
  const [walking, setWalking] = useState(false);
  const done = useRef("");
  useEffect(() => {
    setFiles([]);
    done.current = "";
  }, [root]);
  useEffect(() => {
    const key = `${root}|${version}`;
    if (!root || !wanted || done.current === key) return;
    let on = true;
    setWalking(true);
    (async () => {
      const found: string[] = [],
        queue = [""];
      let asked = 0;
      const worker = async () => {
        while (on && queue.length && found.length < 20000 && asked < 3000) {
          const dir = queue.shift()!;
          asked++;
          try {
            for (const e of (await getTree(root, dir)).entries) {
              if (e.ignored) continue;
              if (e.dir) queue.push(e.path);
              else found.push(e.path);
            }
          } catch {
            /* a folder that can't be read: left out */
          }
        }
      };
      // (A few folders at a time; a worker that finds the queue empty while others still read waits for them.)
      for (let round = 0; on && round < 60 && (round === 0 || queue.length); round++) {
        await Promise.all([worker(), worker(), worker(), worker()]);
        if (on && round % 2 === 0) setFiles([...found]);
      }
      if (on) {
        done.current = key;
        setFiles(found);
        setWalking(false);
      }
    })();
    return () => {
      on = false;
    };
  }, [root, wanted, version]);
  return { files, walking };
}

/** The files whose name has what's typed, best first. */
export function FoundFiles({
  query,
  hits,
  walking,
  at,
  onAt,
  onOpen,
}: {
  query: string;
  hits: string[];
  walking: boolean;
  at: number;
  onAt: (i: number) => void;
  onOpen: (path: string) => void;
}) {
  const { t } = useTranslation("code");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" });
  }, [at]);
  return (
    <div className="cs-tree cs-found" ref={box} role="listbox" aria-label={t("fileTree.found.aria")}>
      {!hits.length && (
        <div className="cs-note">
          {walking ? (
            <>
              <LoaderCircle className="spin" />
              <span>{t("fileTree.found.searching")}</span>
            </>
          ) : (
            <span>{t("fileTree.found.empty", { query })}</span>
          )}
        </div>
      )}
      {hits.map((p, i) => {
        const { Icon, tint } = fileKind(baseName(p));
        return (
          <div
            key={p}
            role="option"
            aria-selected={i === at}
            className={`cs-row${i === at ? " sel on" : ""}`}
            title={p}
            onMouseMove={() => {
              if (i !== at) onAt(i);
            }}
            onClick={() => onOpen(p)}
          >
            <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
            <span className="cs-label">{baseName(p)}</span>
            <small>{dirName(p)}</small>
          </div>
        );
      })}
      {hits.length > 0 && walking && (
        <div className="cs-note">
          <LoaderCircle className="spin" />
          <span>{t("fileTree.found.searching")}</span>
        </div>
      )}
    </div>
  );
}
export function findFiles(query: string, files: string[]): string[] {
  const q = query.trim();
  if (!q) return [];
  const scored: [number, string][] = [];
  for (const f of files) {
    const s = fuzzy(q, f);
    if (s >= 0) scored.push([s, f]);
  }
  return scored
    .sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1]))
    .slice(0, 60)
    .map((x) => x[1]);
}
