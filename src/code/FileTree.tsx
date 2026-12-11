// The folder's files as a tree, in code mode's side bar: folders open one at a time as they're clicked (each asked for
// when first opened), the keyboard walks it, a right-click or the buttons above it make, rename and delete, and it
// keeps up with the disk (what just changed lights up for a moment; the file being worked on has a beating dot).
// Under it, the same files as a flat list to find one by name (the field above the tree, Ctrl+P).
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, ChevronsDownUp, Copy, ExternalLink, FileDiff, FilePlus, Folder, FolderOpen, FolderPlus, LoaderCircle, Lock, Pencil, RefreshCw, Trash2, TriangleAlert } from "lucide-react";
import type { TreeEntry } from "../../shared/code";
import { baseName, deleteEntry, dirName, fileKind, fuzzy, getTree, joinPath, kept, newEntry, parentsOf, renameEntry, revealInExplorer } from "./files";

export type GitMark = "M" | "A" | "D";
export interface TreeDir { entries?: TreeEntry[]; loading?: boolean; error?: string; /** The listing was cut (a folder with thousands of entries). */ more?: boolean }
const under = (path: string, dir: string) => path === dir || path.startsWith(`${dir}/`);
const friendly = (e: unknown) => { const m = (e as Error).message || String(e); return /failed to fetch|networkerror|load failed/i.test(m) ? "The server isn't answering. It may be starting again." : m; };

/** The folder's listings, which folders are open (remembered per folder), and what changed a moment ago. */
export function useTree(root: string | null) {
  const [dirs, setDirs] = useState<Record<string, TreeDir>>({});
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  /** Paths that changed just now, with a number that is new for every change (so the highlight starts again). */
  const [recent, setRecent] = useState<Record<string, number>>({});
  const rootRef = useRef(root), dirsRef = useRef(dirs), pending = useRef(new Set<string>()), timer = useRef(0), stamp = useRef(0);
  rootRef.current = root; dirsRef.current = dirs;

  const load = useCallback((dir: string, quiet = false): Promise<void> => {
    const r = rootRef.current;
    if (!r) return Promise.resolve();
    if (!quiet) setDirs((d) => ({ ...d, [dir]: { ...d[dir], loading: true, error: undefined } }));
    return getTree(r, dir).then((list) => { if (rootRef.current === r) setDirs((d) => ({ ...d, [dir]: { entries: list.entries, more: !!(list as { more?: boolean }).more } })); })
      .catch((e) => {
        if (rootRef.current !== r) return;
        // A folder inside that is gone just closes; the folder itself says what's wrong.
        if (dir && quiet) { setDirs((d) => { const n = { ...d }; delete n[dir]; return n; }); setExpanded((s) => { const n = new Set(s); n.delete(dir); return n; }); }
        else setDirs((d) => ({ ...d, [dir]: { entries: quiet ? d[dir]?.entries : undefined, error: friendly(e) } }));
      });
  }, []);
  useEffect(() => {
    setDirs({}); setRecent({}); pending.current.clear();
    const open = root ? kept.get<string[]>(`code-open:${root}`, []).slice(0, 200) : [];
    setExpanded(new Set(open));
    if (root) { load(""); for (const d of open) load(d, true); }
  }, [root, load]);
  const keep = (s: Set<string>) => { if (rootRef.current) kept.set(`code-open:${rootRef.current}`, [...s]); return s; };
  const toggle = useCallback((dir: string, open?: boolean) => {
    setExpanded((s) => {
      const want = open ?? !s.has(dir);
      if (want === s.has(dir)) return s;
      const n = new Set(s);
      if (want) n.add(dir); else n.delete(dir);
      return keep(n);
    });
    if ((open ?? true) && !dirsRef.current[dir]?.entries) load(dir);
  }, [load]);
  /** Opens every folder above a path, so its row is there to see. */
  const reveal = useCallback((path: string) => {
    const ups = parentsOf(path);
    setExpanded((s) => (ups.every((u) => s.has(u)) ? s : keep(new Set([...s, ...ups]))));
    for (const u of ups) if (!dirsRef.current[u]) load(u, true);
  }, [load]);
  const collapseAll = useCallback(() => setExpanded(keep(new Set())), []);
  const refresh = useCallback(() => { for (const d of Object.keys(dirsRef.current)) load(d, true); if (!dirsRef.current[""]) load(""); }, [load]);
  /** Something changed on disk: the folder it's in is listed again (soon, and once for many changes), and it lights up. */
  const changed = useCallback((path: string, kind: "add" | "change" | "remove", dir: boolean) => {
    if (kind !== "change" || dir) pending.current.add(dirName(path));
    if (kind === "remove") {
      setDirs((d) => { const hit = Object.keys(d).filter((k) => k && under(k, path)); if (!hit.length) return d; const n = { ...d }; for (const k of hit) delete n[k]; return n; });
      setExpanded((s) => ([...s].some((k) => under(k, path)) ? keep(new Set([...s].filter((k) => !under(k, path)))) : s));
    } else {
      const n = ++stamp.current;
      setRecent((r) => ({ ...r, [path]: n }));
      window.setTimeout(() => setRecent((r) => { if (r[path] !== n) return r; const next = { ...r }; delete next[path]; return next; }), 1800);
    }
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { const todo = [...pending.current]; pending.current.clear(); for (const d of todo) if (dirsRef.current[d]) load(d, true); }, 90);
  }, [load]);
  return { dirs, expanded, recent, load, toggle, reveal, collapseAll, refresh, changed };
}
export type Tree = ReturnType<typeof useTree>;

interface Props {
  root: string; tree: Tree;
  /** The file open in the editor, and the one the harness is at (with what it's doing there). */
  active: string | null; live?: { path: string; label: string } | null;
  /** Each changed path's state in git, and each folder with something changed in it. */
  git: Map<string, GitMark>; gitDirs: Map<string, GitMark>;
  /** `pin`: to stay (a double-click, Enter); else it's a look that the next look replaces. */
  onOpen: (path: string, o: { pin: boolean; diff?: boolean }) => void;
  onRenamed: (from: string, to: string) => void; onDeleted: (path: string) => void; onError: (message: string) => void;
  /** Whether a file is kept from the model (a project's patterns): it has a small lock. */
  locked?: (path: string) => boolean;
}
type Row = { e: TreeEntry; depth: number } | { make: "file" | "folder"; dir: string; depth: number } | { note: "loading" | "empty" | "error" | "more"; text?: string; dir: string; depth: number };

export function FileTree({ root, tree, active, live, git, gitDirs, onOpen, onRenamed, onDeleted, onError, locked }: Props) {
  const { dirs, expanded } = tree;
  const box = useRef<HTMLDivElement>(null);
  /** The row the keyboard is on. */
  const [sel, setSel] = useState("");
  const [naming, setNaming] = useState("");
  const [making, setMaking] = useState<{ kind: "file" | "folder"; dir: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; e: TreeEntry | null } | null>(null);

  const rows = useMemo(() => {
    const out: Row[] = [];
    const walk = (dir: string, depth: number) => {
      if (making && making.dir === dir) out.push({ make: making.kind, dir, depth });
      const d = dirs[dir];
      if (!d?.entries) { if (dir) out.push(d?.error ? { note: "error", text: d.error, dir, depth } : { note: "loading", dir, depth }); return; }
      if (!d.entries.length && dir && !(making && making.dir === dir)) out.push({ note: "empty", dir, depth });
      for (const e of d.entries) { out.push({ e, depth }); if (e.dir && expanded.has(e.path)) walk(e.path, depth + 1); }
      if (d.more) out.push({ note: "more", dir, depth });
    };
    walk("", 0);
    return out;
  }, [dirs, expanded, making]);
  const entries = useMemo(() => rows.flatMap((r) => ("e" in r ? [r.e] : [])), [rows]);
  const freshDirs = useMemo(() => { const m = new Map<string, number>(); for (const [p, n] of Object.entries(tree.recent)) for (const u of parentsOf(p)) m.set(u, Math.max(n, m.get(u) || 0)); return m; }, [tree.recent]);
  const liveDirs = useMemo(() => new Set(live ? parentsOf(live.path) : []), [live]);
  /** A path's state in git: its own, or "new" when a folder above it is new as a whole. */
  const markOf = (e: TreeEntry): GitMark | undefined => git.get(e.path) || (e.dir ? gitDirs.get(e.path) : undefined) || (parentsOf(e.path).some((u) => git.get(u) === "A") ? "A" : undefined) || (git.size || gitDirs.size ? undefined : e.git);

  // The open file's row is there to see: the folders above it open, and it's scrolled to.
  useEffect(() => { if (active) { tree.reveal(active); setSel(active); } }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const rowEl = (path: string) => box.current?.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`);
  const shown = active && rows.some((r) => "e" in r && r.e.path === active);
  useEffect(() => { if (active && shown) rowEl(active)?.scrollIntoView({ block: "nearest" }); }, [active, shown]); // eslint-disable-line react-hooks/exhaustive-deps
  // The harness's file too, while it's at it.
  useEffect(() => { if (live) tree.reveal(live.path); }, [live?.path]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const path = joinPath(m.dir, name.trim().replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""));
    try { await newEntry(root, path, m.kind === "folder"); await tree.load(m.dir, true); setSel(path); if (m.kind === "file") onOpen(path, { pin: true }); else tree.toggle(path, true); }
    catch (e) { onError(`"${name.trim()}" wasn't made: ${friendly(e)}`); }
    box.current?.focus();
  };
  const rename = async (e: TreeEntry, name: string) => {
    setNaming("");
    box.current?.focus();
    const to = joinPath(dirName(e.path), name.trim());
    if (!name.trim() || to === e.path) return;
    try { await renameEntry(root, e.path, to); onRenamed(e.path, to); await tree.load(dirName(e.path), true); setSel(to); }
    catch (err) { onError(`"${e.name}" wasn't renamed: ${friendly(err)}`); }
  };
  const remove = async (e: TreeEntry) => {
    if (!confirm(e.dir ? `Delete the folder "${e.name}" and everything in it? (It goes to the Recycle Bin where there is one.)` : `Delete "${e.name}"? (It goes to the Recycle Bin where there is one.)`)) return;
    try { await deleteEntry(root, e.path); onDeleted(e.path); await tree.load(dirName(e.path), true); }
    catch (err) { onError(`"${e.name}" wasn't deleted: ${friendly(err)}`); }
    box.current?.focus();
  };
  const act = (e: TreeEntry, pin: boolean) => { setSel(e.path); if (e.dir) tree.toggle(e.path); else onOpen(e.path, { pin }); };

  const keys = (ev: React.KeyboardEvent) => {
    if (naming || making || ev.target !== box.current) return;
    const i = entries.findIndex((e) => e.path === sel), e = entries[i];
    const to = (k: number) => { const n = entries[Math.max(0, Math.min(entries.length - 1, k))]; if (n) { setSel(n.path); requestAnimationFrame(() => rowEl(n.path)?.scrollIntoView({ block: "nearest" })); } };
    const k = ev.key;
    if (k === "ArrowDown") to(i + 1);
    else if (k === "ArrowUp") to(i < 0 ? 0 : i - 1);
    else if (k === "Home") to(0);
    else if (k === "End") to(entries.length - 1);
    else if (k === "ArrowRight" && e) { if (e.dir && !expanded.has(e.path)) tree.toggle(e.path, true); else if (e.dir) to(i + 1); }
    else if (k === "ArrowLeft" && e) { if (e.dir && expanded.has(e.path)) tree.toggle(e.path, false); else { const up = dirName(e.path); if (up) to(entries.findIndex((x) => x.path === up)); } }
    else if (k === "Enter" && e) act(e, true);
    else if (k === " " && e) act(e, false);
    else if (k === "F2" && e) setNaming(e.path);
    else if (k === "Delete" && e) remove(e);
    else return;
    ev.preventDefault();
  };

  // The right-click menu closes on a click elsewhere, Escape, or when the window loses the pointer.
  useEffect(() => {
    if (!menu) return;
    const close = (ev: Event) => { if (ev instanceof KeyboardEvent ? ev.key === "Escape" : !(ev.target as HTMLElement).closest?.(".cs-ctx")) setMenu(null); };
    const gone = () => setMenu(null);
    document.addEventListener("mousedown", close, true); document.addEventListener("keydown", close, true); window.addEventListener("blur", gone); window.addEventListener("resize", gone);
    return () => { document.removeEventListener("mousedown", close, true); document.removeEventListener("keydown", close, true); window.removeEventListener("blur", gone); window.removeEventListener("resize", gone); };
  }, [menu]);
  const openMenu = (ev: React.MouseEvent, e: TreeEntry | null) => {
    ev.preventDefault(); ev.stopPropagation();
    if (e) setSel(e.path);
    setMenu({ x: Math.min(ev.clientX, window.innerWidth - 224), y: Math.min(ev.clientY, window.innerHeight - (e ? 250 : 110)), e });
  };
  const copy = (text: string) => { navigator.clipboard?.writeText(text).catch(() => { /* not allowed */ }); };
  const reveal = (e: TreeEntry) => { revealInExplorer(root, e.path).catch((err) => onError(`"${e.name}" couldn't be shown in the file manager: ${friendly(err)}`)); };
  const item = (Icon: typeof Copy, label: string, run: () => void, hint = "") => (
    <button type="button" className="menu-item" onClick={() => { setMenu(null); run(); }}><Icon /><span className="grow">{label}</span>{hint && <span className="cap">{hint}</span>}</button>
  );

  const top = dirs[""], selEntry = entries.find((e) => e.path === sel);
  const guides = (depth: number) => Array.from({ length: depth }, (_, i) => <i key={i} className="cs-guide" />);
  const nameBox = (was: string, done: (name: string) => void, cancel: () => void) => (
    <input className="cs-name" autoFocus defaultValue={was} spellCheck={false} aria-label="Name"
      onFocus={(e) => { const dot = was.lastIndexOf("."); e.currentTarget.setSelectionRange(0, dot > 0 ? dot : was.length); }}
      onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => done(e.currentTarget.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = ""; cancel(); } }} />
  );

  return (
    <>
      <div className="cs-tree-head">
        <span>Files</span>
        <button type="button" className="icon-btn" title="New file (in the folder that's selected)" onClick={() => startMaking("file", selEntry)}><FilePlus /></button>
        <button type="button" className="icon-btn" title="New folder (in the folder that's selected)" onClick={() => startMaking("folder", selEntry)}><FolderPlus /></button>
        <button type="button" className="icon-btn" title="Look at the folder again" onClick={tree.refresh}><RefreshCw /></button>
        <button type="button" className="icon-btn" title="Close every folder in the tree" disabled={!expanded.size} onClick={tree.collapseAll}><ChevronsDownUp /></button>
      </div>
      <div className="cs-tree" ref={box} tabIndex={0} role="tree" aria-label="Files" onKeyDown={keys} onContextMenu={(e) => openMenu(e, null)}>
        {!top?.entries && top?.error && <div className="cs-note warn"><TriangleAlert /><span>{top.error}</span><button type="button" className="link-btn" onClick={() => tree.load("")}>Try again</button></div>}
        {!top?.entries && !top?.error && <div className="cs-note"><LoaderCircle className="spin" /><span>Reading the folder…</span></div>}
        {top?.entries && !top.entries.length && !making && <div className="cs-note"><span>This folder is empty. Make a file with the button above, or ask for one.</span></div>}
        {rows.map((r) => {
          if ("make" in r) return (
            <div key={`new:${r.dir}`} className="cs-row making">{guides(r.depth)}<span className="cs-chev" />{r.make === "folder" ? <Folder className="cs-ico dir" /> : <FilePlus className="cs-ico" />}{nameBox("", make, () => setMaking(null))}</div>
          );
          if ("note" in r) return (
            <div key={`note:${r.note}:${r.dir}`} className={`cs-row note${r.note === "error" ? " warn" : ""}`}>{guides(r.depth)}<span className="cs-chev" />{r.note === "loading" ? <><LoaderCircle className="cs-ico spin" /><span className="cs-label">Reading…</span></> : <span className="cs-label">{r.note === "empty" ? "Empty" : r.note === "more" ? "…and more (only the first 2,000 are listed)" : r.text}</span>}</div>
          );
          const { e, depth } = r, open = e.dir && expanded.has(e.path), mark = markOf(e), kind = e.dir ? null : fileKind(e.name);
          const fresh = tree.recent[e.path] || (e.dir && !open ? freshDirs.get(e.path) : 0);
          const beating = live && (live.path === e.path || (e.dir && !open && liveDirs.has(e.path)));
          const Icon = e.dir ? (open ? FolderOpen : Folder) : kind!.Icon;
          return (
            <div key={e.path} data-path={e.path} role="treeitem" aria-expanded={e.dir ? !!open : undefined} aria-selected={e.path === active}
              className={`cs-row${e.path === active ? " on" : ""}${e.path === sel ? " sel" : ""}${e.ignored ? " ignored" : ""}${mark ? ` git-${mark}` : ""}`} title={e.path}
              onClick={() => { box.current?.focus(); act(e, false); }} onDoubleClick={() => { if (!e.dir) onOpen(e.path, { pin: true }); }} onContextMenu={(ev) => openMenu(ev, e)}>
              {fresh ? <span key={fresh} className="cs-fresh" /> : null}
              {guides(depth)}
              {e.dir ? <ChevronRight className={`cs-chev${open ? " open" : ""}`} /> : <span className="cs-chev" />}
              <Icon className={`cs-ico${e.dir ? " dir" : kind!.tint ? ` t-${kind!.tint}` : ""}`} />
              {naming === e.path ? nameBox(e.name, (name) => rename(e, name), () => setNaming("")) : <span className="cs-label">{e.name}</span>}
              {locked?.(e.path) && <span className="cs-lock" title="The model can't read or change this"><Lock /></span>}
              {beating && <span className="cs-beat" title={live!.path === e.path ? live!.label : `${live!.label} (${live!.path})`} />}
              {mark && !e.dir && <b className="cs-git" title={mark === "M" ? "Changed since the last commit" : mark === "A" ? "New: not in the last commit" : "Deleted since the last commit"}>{mark}</b>}
              {mark && e.dir && <span className="cs-git-dot" title="Something in it changed since the last commit" />}
            </div>
          );
        })}
      </div>
      {menu && createPortal(
        <div className="menu cs-ctx" style={{ left: menu.x, top: menu.y }} role="menu">
          {menu.e && !menu.e.dir && item(FolderOpen, "Open", () => onOpen(menu.e!.path, { pin: true }), "Enter")}
          {menu.e && !menu.e.dir && markOf(menu.e) && item(FileDiff, "Show what changed", () => onOpen(menu.e!.path, { pin: true, diff: true }))}
          {item(FilePlus, "New file…", () => startMaking("file", menu.e))}
          {item(FolderPlus, "New folder…", () => startMaking("folder", menu.e))}
          {menu.e && <hr />}
          {menu.e && item(Pencil, "Rename…", () => setNaming(menu.e!.path), "F2")}
          {menu.e && item(Trash2, "Delete", () => remove(menu.e!), "Del")}
          {menu.e && <hr />}
          {menu.e && item(Copy, "Copy its path", () => copy(`${root.replace(/[\\/]+$/, "")}${root.includes("\\") ? "\\" : "/"}${root.includes("\\") ? menu.e!.path.replace(/\//g, "\\") : menu.e!.path}`))}
          {menu.e && item(Copy, "Copy its path in the folder", () => copy(menu.e!.path))}
          {menu.e && item(ExternalLink, "Open in Explorer", () => reveal(menu.e!))}
          {!menu.e && item(RefreshCw, "Look at the folder again", tree.refresh)}
        </div>,
        document.body,
      )}
    </>
  );
}

/** Every file of the folder by path, for finding one by name: the tree is walked folder by folder (left-out folders
 *  skipped) the first time it's wanted, and again after files came or went. */
export function useFileIndex(root: string | null, wanted: boolean, version: number) {
  const [files, setFiles] = useState<string[]>([]);
  const [walking, setWalking] = useState(false);
  const done = useRef("");
  useEffect(() => { setFiles([]); done.current = ""; }, [root]);
  useEffect(() => {
    const key = `${root}|${version}`;
    if (!root || !wanted || done.current === key) return;
    let on = true;
    setWalking(true);
    (async () => {
      const found: string[] = [], queue = [""];
      let asked = 0;
      const worker = async () => {
        while (on && queue.length && found.length < 20000 && asked < 3000) {
          const dir = queue.shift()!;
          asked++;
          try { for (const e of (await getTree(root, dir)).entries) { if (e.ignored) continue; if (e.dir) queue.push(e.path); else found.push(e.path); } } catch { /* a folder that can't be read: left out */ }
        }
      };
      // (A few folders at a time; a worker that finds the queue empty while others still read waits for them.)
      for (let round = 0; on && round < 60 && (round === 0 || queue.length); round++) { await Promise.all([worker(), worker(), worker(), worker()]); if (on && round % 2 === 0) setFiles([...found]); }
      if (on) { done.current = key; setFiles(found); setWalking(false); }
    })();
    return () => { on = false; };
  }, [root, wanted, version]);
  return { files, walking };
}

/** The files whose name has what's typed, best first. */
export function FoundFiles({ query, hits, walking, at, onAt, onOpen }: { query: string; hits: string[]; walking: boolean; at: number; onAt: (i: number) => void; onOpen: (path: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector(".sel")?.scrollIntoView({ block: "nearest" }); }, [at]);
  return (
    <div className="cs-tree cs-found" ref={box} role="listbox" aria-label="Files found">
      {!hits.length && <div className="cs-note">{walking ? <><LoaderCircle className="spin" /><span>Looking through the folder…</span></> : <span>No file has “{query}” in its name.</span>}</div>}
      {hits.map((p, i) => {
        const { Icon, tint } = fileKind(baseName(p));
        return (
          <div key={p} role="option" aria-selected={i === at} className={`cs-row${i === at ? " sel on" : ""}`} title={p} onMouseMove={() => { if (i !== at) onAt(i); }} onClick={() => onOpen(p)}>
            <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} /><span className="cs-label">{baseName(p)}</span><small>{dirName(p)}</small>
          </div>
        );
      })}
      {hits.length > 0 && walking && <div className="cs-note"><LoaderCircle className="spin" /><span>Still looking…</span></div>}
    </div>
  );
}
export function findFiles(query: string, files: string[]): string[] {
  const q = query.trim();
  if (!q) return [];
  const scored: [number, string][] = [];
  for (const f of files) { const s = fuzzy(q, f); if (s >= 0) scored.push([s, f]); }
  return scored.sort((a, b) => b[0] - a[0] || a[1].localeCompare(b[1])).slice(0, 60).map((x) => x[1]);
}
