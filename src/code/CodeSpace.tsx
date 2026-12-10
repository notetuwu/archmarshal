// Code mode's place: the folder's tree as a second side bar, the open files beside it, and the chat (its children)
// beside those. With no file open the chat has all the room beside the side bar; with files open the editor has it
// and the chat is a panel at the right. The tree and the open files keep up with the disk: what the harness changes
// shows as it happens (the changed lines light up), and with follow on, the editor goes where the harness is.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, FileDiff, Folder, FolderOpen, GitBranch, LoaderCircle, Locate, LocateFixed, LocateOff, PanelLeftClose, PanelLeftOpen, RefreshCw, Search, TriangleAlert, X } from "lucide-react";
import type { CodeInfo, CodeStep, GitState, WatchEvent } from "../../shared/code";
import type { Pane, PaneHooks } from "./cm";
import { baseName, dirName, fileKind, fmtSize, getFile, getGit, getInfo, inFolder, kept, parentsOf, saveFile, watchUrl } from "./files";
import { FileTree, FoundFiles, findFiles, useFileIndex, useTree, type GitMark } from "./FileTree";
import { FolderPicker } from "./FolderPicker";
import "./codespace.css";

export interface CodeSpaceProps {
  /** The working folder (absolute), or null: none picked yet (the side bar then offers to open one). */
  folder: string | null;
  /** They picked another folder. */
  onFolder: (folder: string) => void;
  /** The chat's folder can't be changed any more (it has messages): the picker is not offered. */
  locked?: boolean;
  /** What the harness is doing to a file right now, for follow mode: a new `n` is a new thing to follow. With follow
   *  on, the file opens and scrolls there; an edit's changed lines light up. */
  activity?: { n: number; file: string; line?: number; kind: CodeStep["kind"]; live: boolean } | null;
  /** The person asked for a file (clicked it in a step): opens whatever follow says. `diff`: showing what changed. */
  open?: { n: number; file: string; line?: number; diff?: boolean } | null;
  /** The harness is working (the tree and the tabs show it; files it changes reload by themselves). */
  busy?: boolean;
  /** The chat. */
  children: ReactNode;
}

/** An open file's tab. `preview`: only being looked at (the next look takes its place); `diff`: showing what changed. */
interface Tab { path: string; preview?: boolean; diff?: boolean }
/** What's known of an open file. Its text is in the editor. */
interface Doc {
  state: "loading" | "ready" | "error" | "binary" | "big";
  error?: string; mtime: number; size: number; lang: string; dirty: boolean; saving?: boolean;
  /** As git last committed it, when it differs. */
  head?: string;
  /** It changed on disk while there are changes here that aren't saved: what's on disk now. */
  stale?: { text: string; mtime: number; head?: string };
  /** Saving found it changed on disk. */
  conflict?: boolean;
  /** It was deleted on disk. */
  gone?: boolean;
}
const SIDE_W = 250, CHAT_W = 420;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), n));
const DOING: Partial<Record<CodeStep["kind"], string>> = { edit: "editing…", write: "writing…", read: "reading…", search: "searching…" };
/** Kinds of file that are never text: follow doesn't open them. */
const NOT_TEXT = /\.(png|jpe?g|gif|webp|ico|bmp|avif|pdf|zip|gz|tgz|7z|rar|exe|dll|so|dylib|woff2?|ttf|otf|mp[34]|mov|webm|wav|ogg|bin|db|sqlite3?|lockb|node|wasm)$/i;
const friendly = (e: unknown) => { const m = (e as Error).message || String(e); return /failed to fetch|networkerror|load failed/i.test(m) ? "The server isn't answering. It may be starting again." : m; };

export function CodeSpace({ folder, onFolder, locked, activity, open, busy, children }: CodeSpaceProps) {
  const rootEl = useRef<HTMLDivElement>(null), chatEl = useRef<HTMLDivElement>(null), host = useRef<HTMLDivElement>(null), findEl = useRef<HTMLInputElement>(null), tabsEl = useRef<HTMLDivElement>(null);
  // ---- How it's laid out (remembered in the browser) ----
  const [sideW, setSideW] = useState(() => kept.get("code-side-w", SIDE_W));
  const [chatW, setChatW] = useState(() => kept.get("code-chat-w", CHAT_W));
  const [rail, setRail] = useState(() => kept.get("code-side-rail", false));
  /** The space is too narrow for all three: the side bar is a rail, and lies over the editor when asked for (`peek`). */
  const [rootW, setRootW] = useState(1200);
  const [peek, setPeek] = useState(false);
  const [follow, setFollow] = useState(() => kept.get("code-follow", true));
  /** Follow is on, but the person went elsewhere while the harness works. */
  const [paused, setPaused] = useState(false);
  const [picking, setPicking] = useState(false);
  const [info, setInfo] = useState<CodeInfo | null>(null);
  const [note, setNote] = useState<{ text: string; n: number } | null>(null);
  // ---- The open files ----
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [docs, setDocs] = useState<Record<string, Doc>>({});
  const [cursor, setCursor] = useState({ line: 1, col: 1, sel: 0 });
  const [git, setGit] = useState<GitState | null>(null);
  /** Whether changes on disk reach the page ("off": the server isn't answering; the browser keeps trying). */
  const [link, setLink] = useState<"" | "on" | "off">("");
  const [query, setQuery] = useState("");
  const [foundAt, setFoundAt] = useState(0);
  const [indexed, setIndexed] = useState(false);
  const [indexN, setIndexN] = useState(0);
  const [paneReady, setPaneReady] = useState(false);
  const tree = useTree(folder);
  const index = useFileIndex(folder, indexed, indexN);
  const hits = useMemo(() => findFiles(query, index.files), [query, index.files]);

  const pane = useRef<Pane | null>(null), paneP = useRef<Promise<Pane> | null>(null);
  /** Each open file's text as it is on disk (what the editor's is compared with when the disk changes). */
  const texts = useRef(new Map<string, string>());
  const want = useRef<{ path: string; line: number; point: boolean } | null>(null), wantFocus = useRef(""), diffSeen = useRef(new Set<string>());
  const timers = useRef(new Map<string, number>()), noteN = useRef(0);
  /** The folder whose tabs from last time are back (only then are the tabs kept again). */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const now = useRef({ folder, tabs, active, docs, follow, paused, busy, activity });
  now.current = { folder, tabs, active, docs, follow, paused, busy, activity };

  const say = useCallback((text: string) => { const n = ++noteN.current; setNote({ text, n }); window.setTimeout(() => setNote((x) => (x?.n === n ? null : x)), 7000); }, []);
  const patch = useCallback((path: string, p: Partial<Doc>) => setDocs((d) => (d[path] ? { ...d, [path]: { ...d[path], ...p } } : d)), []);
  const fn = useRef({ save: () => {}, took: () => {} });
  /** The editor: fetched and made when the first file is opened. */
  const getPane = useCallback(() => (paneP.current ??= import("./cm").then((m) => {
    const hooks: PaneHooks = {
      onDirty: (path, dirty) => { patch(path, { dirty }); if (dirty) setTabs((ts) => (ts.some((t) => t.path === path && t.preview) ? ts.map((t) => (t.path === path ? { ...t, preview: false } : t)) : ts)); },
      onCursor: (_path, line, col, sel) => setCursor((c) => (c.line === line && c.col === col && c.sel === sel ? c : { line, col, sel })),
      onSave: () => fn.current.save(),
      onType: () => fn.current.took(),
    };
    const p = m.createPane(host.current!, hooks);
    pane.current = p;
    setPaneReady(true);
    return p;
  })), [patch]);
  useEffect(() => () => { pane.current?.destroy(); pane.current = null; paneP.current = null; }, []);

  /** Takes a tab away (without asking), and goes to the one beside it, or to `backTo`. */
  const dropTab = useCallback((path: string, backTo?: string | null) => {
    const { tabs: ts, active: a } = now.current, i = ts.findIndex((t) => t.path === path);
    if (i < 0) return;
    setTabs((list) => list.filter((t) => t.path !== path));
    if (a === path) setActive(backTo !== undefined && (backTo === null || ts.some((t) => t.path === backTo)) ? backTo : (ts[i + 1] || ts[i - 1])?.path ?? null);
  }, []);
  /** Reads a file into its tab. `quiet`: a tab from last time, dropped if the file can't be read; `auto`: opened by
   *  follow, dropped if it isn't text (going back to the tab given). */
  const loadDoc = useCallback(async (path: string, o: { quiet?: boolean; auto?: string | null } = {}) => {
    const root = now.current.folder;
    if (!root) return;
    setDocs((d) => ({ ...d, [path]: { state: "loading", mtime: 0, size: 0, lang: "", dirty: false } }));
    try {
      const [f, p] = await Promise.all([getFile(root, path), getPane()]);
      if (now.current.folder !== root || !now.current.tabs.some((t) => t.path === path)) return;
      if (f.text == null) {
        if (o.auto !== undefined || o.quiet) return dropTab(path, o.auto);
        return setDocs((d) => ({ ...d, [path]: { state: f.tooBig ? "big" : "binary", mtime: f.mtime, size: f.size, lang: "", dirty: false } }));
      }
      texts.current.set(path, f.text);
      const lang = p.set(path, f.text);
      setDocs((d) => ({ ...d, [path]: { state: "ready", mtime: f.mtime, size: f.size, head: f.head, lang, dirty: false } }));
    } catch (e) {
      if (now.current.folder !== root) return;
      if (o.quiet || o.auto !== undefined) dropTab(path, o.auto);
      else setDocs((d) => (d[path] ? { ...d, [path]: { state: "error", error: friendly(e), mtime: 0, size: 0, lang: "", dirty: false } } : d));
    }
  }, [getPane, dropTab]);

  /** Opens a file in a tab (or goes to its tab). `pin`: to stay; without it, it takes the place of the tab that is
   *  only being looked at. `auto`: follow did it. */
  const openFile = useCallback((path: string, o: { pin?: boolean; line?: number; diff?: boolean; auto?: boolean; focus?: boolean } = {}) => {
    const { tabs: ts, docs: ds, active: a } = now.current;
    const had = ts.find((t) => t.path === path);
    if (had) { if ((had.preview && o.pin) || (o.diff !== undefined && !!had.diff !== o.diff)) setTabs((list) => list.map((t) => (t.path === path ? { ...t, preview: t.preview && !o.pin, diff: o.diff ?? t.diff } : t))); }
    else {
      const tab: Tab = { path, preview: !o.pin, diff: o.diff };
      const look = o.pin ? -1 : ts.findIndex((t) => t.preview && !ds[t.path]?.dirty);
      setTabs((list) => (look >= 0 && list[look]?.path === ts[look].path ? list.map((t, i) => (i === look ? tab : t)) : [...list, tab]));
    }
    setActive(path);
    if (o.line) want.current = { path, line: o.line, point: true };
    if (o.focus) wantFocus.current = path;
    if (!had || ds[path]?.state === "error") loadDoc(path, o.auto ? { auto: a } : {});
    setPeek(false);
  }, [loadDoc]);
  const closeTab = useCallback((path: string) => {
    if (now.current.docs[path]?.dirty && !confirm(`"${baseName(path)}" has changes that aren't saved. Close it anyway?`)) return;
    dropTab(path);
  }, [dropTab]);
  // A file whose tab is gone is forgotten.
  useEffect(() => {
    const openNow = new Set(tabs.map((t) => t.path));
    setDocs((d) => (Object.keys(d).every((k) => openNow.has(k)) ? d : Object.fromEntries(Object.entries(d).filter(([k]) => openNow.has(k)))));
    for (const k of [...texts.current.keys()]) if (!openNow.has(k)) { texts.current.delete(k); pane.current?.drop(k); diffSeen.current.delete(k); }
  }, [tabs]);

  // ---- Another folder: everything starts over, with the tabs it had last time ----
  useEffect(() => {
    for (const k of texts.current.keys()) pane.current?.drop(k);
    texts.current.clear(); diffSeen.current.clear(); want.current = null;
    const was = folder ? kept.get<{ tabs: string[]; active: string | null }>(`code-tabs:${folder}`, { tabs: [], active: null }) : { tabs: [], active: null };
    const paths = (Array.isArray(was.tabs) ? was.tabs : []).filter((p) => typeof p === "string").slice(0, 12);
    const list = paths.map((path) => ({ path }));
    now.current = { ...now.current, folder, tabs: list };
    setTabs(list); setActive(paths.includes(was.active || "") ? was.active : paths[0] ?? null); setDocs({}); setGit(null); setQuery(""); setLink(""); setIndexed(false); setPaused(false);
    for (const p of paths) loadDoc(p, { quiet: true });
    setLoadedFor(folder);
    getInfo().then(setInfo).catch(() => { /* the recent folders just aren't listed */ });
  }, [folder, loadDoc]);
  useEffect(() => { if (folder && loadedFor === folder) kept.set(`code-tabs:${folder}`, { tabs: tabs.map((t) => t.path), active }); }, [folder, loadedFor, tabs, active]);

  // ---- Saving ----
  const save = useCallback(async (path: string | null = now.current.active, overwrite = false) => {
    const root = now.current.folder, doc = path ? now.current.docs[path] : undefined, p = pane.current;
    if (!root || !path || !doc || doc.state !== "ready" || !p || doc.saving || (!doc.dirty && !overwrite && !doc.gone)) return;
    const text = p.text(path);
    patch(path, { saving: true });
    try {
      const r = await saveFile(root, path, text, overwrite || doc.gone ? undefined : doc.mtime);
      if ("conflict" in r) return patch(path, { saving: false, conflict: true });
      texts.current.set(path, text);
      p.saved(path, text);
      patch(path, { saving: false, mtime: r.mtime, conflict: false, stale: undefined, gone: false, size: new Blob([text]).size });
    } catch (e) { patch(path, { saving: false }); say(`"${baseName(path)}" wasn't saved: ${friendly(e)}`); }
  }, [patch, say]);
  /** The file changed on disk (or might have): if it's the same as here, nothing; if nothing is unsaved here (or
   *  `force`), its new text goes in where it differs and those lines light up; else the person is asked. */
  const disk = useCallback(async (path: string, force = false) => {
    const root = now.current.folder;
    if (!root || !now.current.docs[path]) return;
    if (now.current.docs[path].saving) { window.setTimeout(() => disk(path, force), 200); return; } // (our own save: wait for its answer)
    let f;
    try { f = await getFile(root, path); } catch (e) { if (force) say(`"${baseName(path)}" couldn't be read: ${friendly(e)}`); return; }
    const doc = now.current.docs[path], p = pane.current;
    if (!doc || now.current.folder !== root || doc.state === "loading") return;
    if (doc.saving) { window.setTimeout(() => disk(path, force), 200); return; }
    if (f.text == null) { if (doc.state !== "ready") patch(path, { state: f.tooBig ? "big" : "binary", size: f.size }); return; }
    if (doc.state !== "ready" || !p || !p.has(path)) {
      if (!p) return;
      texts.current.set(path, f.text);
      return patch(path, { state: "ready", error: undefined, lang: p.set(path, f.text), mtime: f.mtime, size: f.size, head: f.head, dirty: false });
    }
    if (f.text === texts.current.get(path) && !force) return patch(path, { mtime: f.mtime, head: f.head, gone: false, stale: undefined });
    if (doc.dirty && !force) return patch(path, { stale: { text: f.text, mtime: f.mtime, head: f.head }, gone: false });
    texts.current.set(path, f.text);
    const first = p.replace(path, f.text, true);
    patch(path, { mtime: f.mtime, size: f.size, head: f.head, stale: undefined, conflict: false, gone: false, dirty: false });
    // Following: the view goes to where it changed.
    const s = now.current;
    if (first && s.follow && !s.paused && s.busy && s.active === path) p.reveal(path, first, false);
  }, [patch, say]);
  const keepMine = (path: string) => {
    const st = docs[path]?.stale;
    if (!st) return;
    texts.current.set(path, st.text);
    pane.current?.saved(path, st.text);
    patch(path, { stale: undefined, mtime: st.mtime, head: st.head });
  };

  // ---- Git, and what happens on disk ----
  const refreshGit = useCallback(() => { const root = now.current.folder; if (root) getGit(root).then((g) => { if (now.current.folder === root) setGit(g); }).catch(() => { /* no marks then */ }); }, []);
  const treeRef = useRef(tree);
  treeRef.current = tree;
  useEffect(() => {
    if (!folder) return;
    refreshGit();
    let es: EventSource, was = false, bump = 0, again = 0, over = false, tries = 0;
    const soon = (path: string) => { clearTimeout(timers.current.get(path)); timers.current.set(path, window.setTimeout(() => { timers.current.delete(path); disk(path); }, 70)); };
    // The stream ends when the server starts again (or the folder is gone): it's asked for anew until it's back. (The
    // browser only tries again by itself when the connection broke, not when the server said no.)
    const listen = () => {
      es = new EventSource(watchUrl(folder));
      es.onmessage = heard;
      es.onerror = () => { setLink("off"); es.close(); clearTimeout(again); if (!over) again = window.setTimeout(listen, Math.min(10000, 1000 * ++tries)); };
    };
    const heard = (m: MessageEvent) => {
      let ev: WatchEvent;
      try { ev = JSON.parse(m.data); } catch { return; }
      if (ev.type === "ready") {
        setLink("on"); tries = 0;
        // Back after the server was away: things may have changed meanwhile.
        if (was) { treeRef.current.refresh(); refreshGit(); for (const t of now.current.tabs) soon(t.path); }
        was = true;
      } else if (ev.type === "git") { refreshGit(); for (const t of now.current.tabs) if (t.diff) soon(t.path); }
      else if (ev.type === "change") {
        const { path, kind, dir } = ev;
        treeRef.current.changed(path, kind, dir);
        if (kind !== "change") { clearTimeout(bump); bump = window.setTimeout(() => setIndexN((n) => n + 1), 600); }
        for (const t of now.current.tabs) {
          if (t.path === path && !dir) { if (kind === "remove") { clearTimeout(timers.current.get(path)); patch(path, { gone: true }); } else soon(path); }
          else if (dir && kind === "remove" && t.path.startsWith(`${path}/`)) patch(t.path, { gone: true });
        }
      }
    };
    listen();
    return () => { over = true; es.close(); clearTimeout(again); clearTimeout(bump); for (const t of timers.current.values()) clearTimeout(t); timers.current.clear(); };
  }, [folder, disk, patch, refreshGit]);
  const gitMap = useMemo(() => new Map<string, GitMark>((git?.repo ? git.changes : []).map((c) => [c.path.replace(/\/+$/, ""), c.git])), [git]);
  const gitDirs = useMemo(() => { const m = new Map<string, GitMark>(); for (const [p, g] of gitMap) for (const u of parentsOf(p)) if (m.get(u) !== "M") m.set(u, g === "A" && !m.has(u) ? "A" : "M"); return m; }, [gitMap]);
  /** What a file is compared with for "Changes": git's last commit; nothing ("") for a new file; null: nothing to show. */
  const originalOf = useCallback((path: string): string | null => {
    const head = docs[path]?.head;
    if (head != null) return head;
    return gitMap.get(path) === "A" || parentsOf(path).some((u) => gitMap.get(u) === "A") ? "" : null;
  }, [docs, gitMap]);

  // ---- The editor shows the tab that's chosen ----
  useEffect(() => {
    const p = pane.current;
    if (!p) return;
    const ok = !!active && docs[active]?.state === "ready" && p.has(active);
    p.show(ok ? active : null);
    if (!ok || !active) return;
    const orig = tabs.find((t) => t.path === active)?.diff ? originalOf(active) : null;
    p.diff(active, orig);
    const w = want.current;
    if (w && w.path === active) { want.current = null; p.reveal(active, w.line, w.point); }
    else if (orig != null && !diffSeen.current.has(active)) p.reveal(active, p.firstChange(active), false);
    if (orig != null) diffSeen.current.add(active); else diffSeen.current.delete(active);
    if (wantFocus.current === active) { wantFocus.current = ""; p.focus(); }
  }, [active, docs, tabs, paneReady, originalOf]);
  useEffect(() => { tabsEl.current?.querySelector(".cs-tab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [active, tabs.length]);

  // ---- Follow: the editor goes where the harness is, until the person goes elsewhere ----
  const took = useCallback(() => { const s = now.current; if (s.follow && !s.paused && (s.busy || s.activity?.live)) setPaused(true); }, []);
  fn.current = { save: () => { save(); }, took };
  const goTo = useCallback((a: NonNullable<CodeSpaceProps["activity"]>) => {
    const root = now.current.folder, path = root ? inFolder(root, a.file) : null;
    if (!path || NOT_TEXT.test(path)) return;
    openFile(path, { line: a.line, auto: true });
  }, [openFile]);
  const actN = activity?.n;
  useEffect(() => { if (activity && follow && !paused) goTo(activity); }, [actN]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new run starts following again.
  useEffect(() => { if (busy) setPaused(false); }, [busy]);
  const toggleFollow = () => {
    if (follow && paused) { setPaused(false); if (activity?.live) goTo(activity); return; }
    setFollow(!follow); kept.set("code-follow", !follow); setPaused(false);
    if (!follow && activity?.live) goTo(activity);
  };
  const openN = open?.n;
  useEffect(() => {
    if (!open || !folder) return;
    const path = inFolder(folder, open.file);
    if (!path) return say(`"${baseName(open.file)}" is outside the folder, so it can't be opened here.`);
    took();
    openFile(path, { pin: true, line: open.line, diff: open.diff });
  }, [openN]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveAt = activity?.live && folder ? inFolder(folder, activity.file) : null;
  const doing = activity ? DOING[activity.kind] || "working…" : "";
  const live = useMemo(() => (liveAt ? { path: liveAt, label: `It's ${doing.replace("…", "")} this now` } : null), [liveAt, doing]);

  // ---- The tree's own doings reach the tabs ----
  const renamed = (from: string, to: string) => {
    const move = (p: string) => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
    for (const t of tabs) { const next = move(t.path); if (next === t.path) continue; pane.current?.rename(t.path, next); const text = texts.current.get(t.path); if (text != null) { texts.current.delete(t.path); texts.current.set(next, text); } }
    setDocs((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [move(k), v])));
    setTabs((ts) => ts.map((t) => ({ ...t, path: move(t.path) })));
    setActive((a) => (a ? move(a) : a));
  };
  const deleted = (path: string) => { const hit = tabs.filter((t) => t.path === path || t.path.startsWith(`${path}/`)); for (const t of hit) dropTab(t.path); };

  // ---- Widths: dragged, and kept ----
  useEffect(() => {
    const el = rootEl.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRootW(el.offsetWidth));
    setRootW(el.offsetWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const editing = tabs.length > 0;
  const narrow = rootW < 760 && editing;
  const railed = !!folder && (narrow ? !peek : rail);
  /** The chat's width beside the editor: what was asked for, as far as the editor keeps room of its own. */
  const chatMax = Math.max(280, rootW - (railed || narrow ? 45 : sideW + 1) - 400);
  const chatShown = clamp(chatW, 280, chatMax);
  const drag = (which: "side" | "chat") => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget, x0 = e.clientX, total = rootEl.current?.offsetWidth || 1200;
    const w0 = which === "side" ? sideW : chatShown;
    let w = w0;
    el.setPointerCapture(e.pointerId); el.classList.add("on");
    const move = (ev: PointerEvent) => {
      w = which === "side" ? clamp(w0 + ev.clientX - x0, 170, Math.min(520, total - 420)) : clamp(w0 - (ev.clientX - x0), 280, total - (railed || narrow ? 45 : sideW + 1) - 300);
      (which === "side" ? setSideW : setChatW)(w);
    };
    const up = () => { el.classList.remove("on"); el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); kept.set(which === "side" ? "code-side-w" : "code-chat-w", w); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  const resetW = (which: "side" | "chat") => { if (which === "side") { setSideW(SIDE_W); kept.set("code-side-w", SIDE_W); } else { setChatW(CHAT_W); kept.set("code-chat-w", CHAT_W); } };
  const setRailed = (on: boolean) => { if (narrow) setPeek(!on); else { setRail(on); kept.set("code-side-rail", on); } };

  // ---- Keys for the whole space: Ctrl+P finds a file, Ctrl+S saves the one open ----
  const focusFind = () => { setRailed(false); setIndexed(true); requestAnimationFrame(() => { findEl.current?.focus(); findEl.current?.select(); }); };
  const keys = (e: React.KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || !folder) return;
    const k = e.key.toLowerCase();
    if (k === "p" && !e.shiftKey) { e.preventDefault(); e.stopPropagation(); focusFind(); }
    else if (k === "s" && !e.defaultPrevented && !(e.target as HTMLElement).closest?.(".cm-editor")) { e.preventDefault(); save(); }
  };
  const pickFound = (path: string | undefined) => { if (!path) return; took(); setQuery(""); openFile(path, { pin: true, focus: true }); };
  const findKeys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setFoundAt((i) => clamp(i + (e.key === "ArrowDown" ? 1 : -1), 0, hits.length - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); pickFound(hits[foundAt]); }
    else if (e.key === "Escape") { e.preventDefault(); if (query) setQuery(""); else if (active) pane.current?.focus(); else e.currentTarget.blur(); }
  };

  const doc = active ? docs[active] : undefined, tab = tabs.find((t) => t.path === active);
  const canDiff = !!active && doc?.state === "ready" && originalOf(active) != null;
  const toggleDiff = () => { if (active) setTabs((ts) => ts.map((t) => (t.path === active ? { ...t, diff: !t.diff, preview: false } : t))); };
  const sameName = (t: Tab) => tabs.some((o) => o !== t && baseName(o.path) === baseName(t.path));
  const followBtn = (
    <button type="button" className={`icon-btn cs-follow${follow ? (paused ? " paused" : " on") : ""}`} onClick={toggleFollow} aria-pressed={follow}
      title={!follow ? "Follow is off. Switch it on to have each file open as it's read or changed, at the place it happens."
        : paused ? "Follow is paused, because you went elsewhere while it works. Click to follow again."
        : "Following: each file opens as it's read or changed, at the place it happens. Click to stop following."}>
      {!follow ? <LocateOff /> : paused ? <Locate /> : <LocateFixed />}
    </button>
  );
  const changes = git?.repo ? git.changes.length : 0;

  return (
    <div ref={rootEl} className={`cs${editing ? " editing" : ""}${railed ? " railed" : ""}${narrow && peek ? " peek" : ""}${busy ? " busy" : ""}`} style={{ "--cs-side": `${sideW}px`, "--cs-chat": `${chatShown}px` } as React.CSSProperties} onKeyDown={keys}>
      {railed ? (
        <nav className="cs-rail" aria-label="Files">
          <button type="button" className="icon-btn" title={`Show the files of ${baseName(folder!)}`} onClick={() => setRailed(false)}><PanelLeftOpen /></button>
          <button type="button" className="icon-btn" title="Find a file by its name (Ctrl+P)" onClick={focusFind}><Search /></button>
          {followBtn}
          {busy && <span className="cs-rail-busy" title="It's working in this folder…"><LoaderCircle className="spin" /></span>}
        </nav>
      ) : (
        <nav className="cs-side" aria-label="Files">
          {!folder ? (
            <div className="cs-start">
              <FolderOpen className="cs-start-ico" />
              <b>No folder yet</b>
              <p>{locked ? "This chat has no folder to work in." : "Pick the folder this chat works in: its files show here, and what's done to them as it happens."}</p>
              {!locked && <button type="button" className="btn primary" onClick={() => setPicking(true)}><Folder /> Open a folder</button>}
              {!locked && !!info?.recent.length && (
                <div className="cs-recent">
                  <div className="menu-head">Used lately</div>
                  {info.recent.slice(0, 6).map((r) => <button type="button" key={r} className="cs-recent-row" title={r} onClick={() => onFolder(r)}><Folder /><span><b>{baseName(r)}</b><small>{r}</small></span></button>)}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="cs-side-top">
                <button type="button" className="icon-btn" title="Fold the files away (they stay a click away)" onClick={() => setRailed(true)}><PanelLeftClose /></button>
                {locked
                  ? <span className="cs-folder" title={`${folder}\nThe folder stays the same once the chat has messages.`}><b>{baseName(folder)}</b></span>
                  : <button type="button" className="cs-folder" title={`${folder}\nClick to work in another folder`} onClick={() => setPicking(true)}><b>{baseName(folder)}</b><ChevronDown /></button>}
                {busy && <span className="cs-working dots" title="It's working in this folder">working</span>}
                {followBtn}
              </div>
              <div className="cs-find">
                <Search />
                <input ref={findEl} value={query} spellCheck={false} placeholder="Find a file" aria-label="Find a file by its name" title="Find a file by its name (Ctrl+P)"
                  onChange={(e) => { setQuery(e.target.value); setFoundAt(0); setIndexed(true); }} onFocus={() => setIndexed(true)} onKeyDown={findKeys} />
                {query ? <button type="button" className="icon-btn" title="Back to the tree (Esc)" onClick={() => { setQuery(""); findEl.current?.focus(); }}><X /></button> : <kbd>Ctrl P</kbd>}
              </div>
              {query.trim()
                ? <FoundFiles query={query.trim()} hits={hits} walking={index.walking} at={foundAt} onAt={setFoundAt} onOpen={pickFound} />
                : <FileTree root={folder} tree={tree} active={active} live={live} git={gitMap} gitDirs={gitDirs} onError={say} onRenamed={renamed} onDeleted={deleted}
                    onOpen={(path, o) => { took(); openFile(path, { pin: o.pin, diff: o.diff, focus: o.pin }); }} />}
              <div className="cs-side-foot">
                {git?.repo ? <span className="cs-branch" title={`On the branch ${git.branch}${changes ? `, with ${changes} ${changes === 1 ? "file" : "files"} changed since the last commit` : ", nothing changed since the last commit"}`}><GitBranch /><span>{git.branch || "no branch"}</span>{changes > 0 && <b>{changes}</b>}</span> : <span className="cs-branch" />}
                {link === "off" && <span className="cs-offline" title="Changes on disk don't reach the page right now: the server isn't answering. It's tried again by itself."><TriangleAlert /> not live</span>}
              </div>
            </>
          )}
        </nav>
      )}
      {!railed && folder && !narrow && <div className="cs-split" role="separator" aria-orientation="vertical" title="Drag to make the files wider or narrower (double-click: the usual width)" onPointerDown={drag("side")} onDoubleClick={() => resetW("side")} />}
      {narrow && peek && <div className="cs-shade" onClick={() => setPeek(false)} />}

      <section className="cs-edit" hidden={!editing} aria-label="Open files">
        <div className="cs-tabbar">
          <div className="cs-tabs" ref={tabsEl} role="tablist" onWheel={(e) => { if (e.deltaY && !e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }}>
            {tabs.map((t) => {
              const d = docs[t.path], { Icon, tint } = fileKind(baseName(t.path)), isLive = liveAt === t.path, mark = gitMap.get(t.path);
              return (
                <div key={t.path} role="tab" tabIndex={0} aria-selected={t.path === active} title={`${t.path}${t.preview ? "\nOnly being looked at: double-click to keep the tab" : ""}`}
                  className={`cs-tab${t.path === active ? " on" : ""}${t.preview ? " preview" : ""}${d?.dirty ? " dirty" : ""}${isLive ? " live" : ""}${d?.gone ? " gone" : ""}${mark ? ` git-${mark}` : ""}`}
                  onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }} onAuxClick={(e) => { if (e.button === 1) closeTab(t.path); }}
                  onClick={() => { if (t.path !== active) took(); wantFocus.current = t.path; setActive(t.path); }} onDoubleClick={() => setTabs((ts) => ts.map((x) => (x.path === t.path ? { ...x, preview: false } : x)))}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setActive(t.path); } }}>
                  <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />
                  <span className="cs-tab-name">{baseName(t.path)}</span>
                  {sameName(t) && dirName(t.path) && <small>{baseName(dirName(t.path))}</small>}
                  {isLive && <span className="cs-doing"><i />{doing}</span>}
                  <button type="button" className="icon-btn cs-tab-x" tabIndex={-1} title={d?.dirty ? "Close (it has changes that aren't saved)" : "Close (or middle-click the tab)"} onClick={(e) => { e.stopPropagation(); closeTab(t.path); }}><X /><i /></button>
                </div>
              );
            })}
          </div>
          <div className="cs-tabtools">
            <button type="button" className={`icon-btn${tab?.diff && canDiff ? " on" : ""}`} disabled={!canDiff} aria-pressed={!!tab?.diff && canDiff} onClick={toggleDiff}
              title={!canDiff ? "Nothing changed in this file since the last commit (or the folder isn't a git repository)" : tab?.diff ? "Showing what changed since the last commit. Click to show the file alone." : "Show what changed in this file since the last commit"}><FileDiff /></button>
            <button type="button" className="icon-btn" disabled={doc?.state !== "ready"} title="Find in this file (Ctrl+F)" onClick={() => pane.current?.find()}><Search /></button>
            {followBtn}
          </div>
        </div>
        {doc?.state === "ready" && doc.gone && <div className="cs-bar warn"><TriangleAlert /><span>This file was deleted on disk. Saving makes it again.</span><button type="button" className="btn small" onClick={() => active && save(active, true)}>Save it again</button><button type="button" className="btn small" onClick={() => active && dropTab(active)}>Close</button></div>}
        {doc?.state === "ready" && !doc.gone && doc.stale && <div className="cs-bar warn"><TriangleAlert /><span>It changed on disk, and you have changes here that aren't saved.</span><button type="button" className="btn small" title="Take what's on disk; your changes here are lost" onClick={() => active && disk(active, true)}>Reload</button><button type="button" className="btn small" title="Go on with your text; saving puts it over what's on disk" onClick={() => active && keepMine(active)}>Keep mine</button></div>}
        {doc?.state === "ready" && !doc.gone && !doc.stale && doc.conflict && <div className="cs-bar warn"><TriangleAlert /><span>Not saved: the file changed on disk since it was opened.</span><button type="button" className="btn small" title="Put your text over what's on disk" onClick={() => active && save(active, true)}>Overwrite</button><button type="button" className="btn small" title="Take what's on disk; your changes here are lost" onClick={() => active && disk(active, true)}>Reload</button></div>}
        <div className="cs-body">
          <div className="cs-host" ref={host} hidden={doc?.state !== "ready"} />
          {doc?.state === "loading" && <div className="cs-none"><LoaderCircle className="spin" /> Opening…</div>}
          {doc?.state === "error" && <div className="cs-none warn"><TriangleAlert /><span>{doc.error}</span><button type="button" className="btn small" onClick={() => active && loadDoc(active)}><RefreshCw /> Try again</button></div>}
          {doc?.state === "binary" && <div className="cs-none"><span>{baseName(active!)} isn't text, so it can't be shown here ({fmtSize(doc.size)}).</span></div>}
          {doc?.state === "big" && <div className="cs-none"><span>{baseName(active!)} is too big to open here ({fmtSize(doc.size)}).</span></div>}
        </div>
        <div className="cs-status">
          <span className="cs-status-path" title={active || ""}>{(active || "").split("/").map((part, i, all) => <span key={i}>{part}{i < all.length - 1 && <i>/</i>}</span>)}</span>
          {doc?.state === "ready" && <>
            <span title="Line and column of the cursor">Ln {cursor.line}, Col {cursor.col}{cursor.sel ? ` (${cursor.sel} selected)` : ""}</span>
            <span>{doc.lang || "Plain text"}</span>
            <span className={`cs-saved${doc.dirty ? " dirty" : ""}`} title={doc.dirty ? "There are changes that aren't saved. Ctrl+S saves." : "What's here is what's on disk"}>{doc.saving ? "Saving…" : doc.dirty ? "Unsaved" : "Saved"}</span>
          </>}
        </div>
      </section>
      {editing && <div className="cs-split" role="separator" aria-orientation="vertical" title="Drag to make the chat wider or narrower (double-click: the usual width)" onPointerDown={drag("chat")} onDoubleClick={() => resetW("chat")} />}
      <div ref={chatEl} className="cs-chat">{children}</div>
      {note && <div className="cs-toast"><div className="toast warn"><TriangleAlert /><span>{note.text}</span><button type="button" className="icon-btn" title="Close" onClick={() => setNote(null)}><X /></button></div></div>}
      {picking && <FolderPicker start={folder} recent={info?.recent || []} onPick={onFolder} onClose={() => setPicking(false)} />}
    </div>
  );
}
