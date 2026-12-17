// Code mode's place: the folder's tree as a second side bar, the open files beside it, and the chat (its children)
// beside those. With no file open the chat has all the room beside the side bar; with files open the editor has it
// and the chat is a panel at the right. The files are in groups of tabs that can lie side by side (space.ts,
// EditorGroups.tsx). The tree and the open files keep up with the disk: what the harness changes shows as it happens
// (the changed lines light up), and with follow on, the editor goes where the harness is.
import { askConfirm } from "../Ask";
import { type Events, sharedEvents } from "../sharedEvents";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatList } from "../i18n/format";
import {
  Building2,
  ChartColumn,
  Check,
  ChevronRight,
  ChevronDown,
  CircleX,
  Download,
  Files,
  FileType,
  Folder,
  ListTodo,
  FolderOpen,
  GitBranch,
  LoaderCircle,
  Locate,
  LocateFixed,
  LocateOff,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCw,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import type { CodeInfo, CodeStep, GitCommit, GitState, WatchEvent } from "../../shared/code";
import type { EditorHooks, Editors } from "./cm";
import type { LspInfo } from "./lsp";
import {
  baseName,
  dirName,
  fileKind,
  folderName,
  fmtSize,
  friendly,
  hiddenBy,
  isImage,
  previewOf,
  getFile,
  getGit,
  getInfo,
  getLog,
  getShow,
  inFolder,
  kept,
  parentsOf,
  saveFile,
  unreachable,
  watchUrl,
} from "./files";
import { FileTree, FoundFiles, findFiles, useFileIndex, useTree, type GitMark } from "./FileTree";
import { FolderPicker } from "./FolderPicker";
import { EditorGroups, type EditorCtx } from "./EditorGroups";
import { GitPanels } from "./GitPanels";
import { ExtraFolder, type ExtraRoot } from "./FolderSection";
import {
  EMPTY,
  activate,
  activeOf,
  addTab,
  canSplit,
  evenOut,
  focusedOf,
  fromKept,
  groupOf,
  groupsOf,
  keepOnly,
  keptOf,
  mapGroups,
  mapTabs,
  moveTab,
  removeTab,
  resize,
  tabsOf,
  type Doc,
  type Space,
  type Tab,
} from "./space";
import { label, keysOf, pick, repick, run, useCommands, type PickItem } from "../commands";
import { NavHistory, mouseNav, type Place } from "./navHistory";
import { crumbsShown, setCrumbsShown } from "./Breadcrumbs";
import type { SideProps } from "./side/types";
import { AiStatus } from "./ext/inlineAi-status";
import { FormatStatus } from "./ext/format-menu";
import { autoSave, setAutoSave } from "./autosave";
import { commitWanted, gitMoved, gitPrefs, onGitPrefs, setGitPrefs } from "./git-prefs";
import { formattedBy } from "./ext/format-store";
import { AskBridge } from "./ext/inlineAsk-bridge";
import { useRefSource } from "./chatRef";
import { CursorPos, CursorStore, useSettledCursor } from "./cursorPos";
import { SearchPanel } from "./side/SearchPanel";
import { TodoPanel } from "./side/TodoPanel";
import { ProblemsPanel } from "./side/ProblemsPanel";
import { StatsPanel } from "./side/StatsPanel";
import { TypesPanel } from "./side/TypesPanel";
// The styles of the code view's parts, each beside the part it belongs to (after styles.css, so they have the say).
import "./css/side.css";
import "./css/tree.css";
import "./css/git.css";
import "./css/search.css";
import "./css/todo.css";
import "./css/problems.css";
import "./css/stats.css";
import "./css/types.css";
import "./css/nav.css";
import "./css/hover.css";
import "./css/completion.css";
import "./css/errorlens.css";
import "./css/links.css";
import "./css/contextmenu.css";
import "./css/snippets.css";
import "./css/inlineai.css";
import "./css/codetheme.css";
import "./css/peek.css";
import "./css/scrollbar.css";
import "./css/indentguides.css";
import "./css/inlineask.css";

/** The tabs at the top of the side bar: the files, and what else is done with the folder. `Panel`: a tab that is a
 *  file of its own in side/ (the files and source control are drawn here). */
const SIDE_TABS: {
  id: string;
  name: string;
  icon: typeof Files;
  command: string;
  Panel?: (p: SideProps) => ReactNode;
}[] = [
  { id: "files", name: "codeSpace.side.files", icon: Files, command: "side.files" },
  { id: "search", name: "codeSpace.side.search", icon: Search, command: "side.search", Panel: SearchPanel },
  { id: "git", name: "codeSpace.side.git", icon: GitBranch, command: "side.git" },
  { id: "problems", name: "codeSpace.side.problems", icon: CircleX, command: "side.problems", Panel: ProblemsPanel },
  { id: "todos", name: "codeSpace.side.todos", icon: ListTodo, command: "side.todos", Panel: TodoPanel },
  { id: "stats", name: "codeSpace.side.stats", icon: ChartColumn, command: "side.stats", Panel: StatsPanel },
  { id: "types", name: "codeSpace.side.types", icon: FileType, command: "side.types", Panel: TypesPanel },
  // (Only in a project: the project's page draws it, CodeSpaceProps.office.)
  { id: "office", name: "codeSpace.side.office", icon: Building2, command: "side.office" },
];

export interface CodeSpaceProps {
  /** The working folder (absolute), or null: none picked yet (the side bar then offers to open one). */
  folder: string | null;
  /** They picked another folder. */
  onFolder: (folder: string) => void;
  /** The chat's folder can't be changed any more (it has messages): the picker is not offered. */
  locked?: boolean;
  /** The name the page's head already shows for this folder (a project's): the side bar doesn't say it again. */
  named?: string;
  /** What the harness is doing to a file right now, for follow mode: a new `n` is a new thing to follow. With follow
   *  on, the file opens and scrolls there; an edit's changed lines light up. */
  activity?: {
    n: number;
    file: string;
    line?: number;
    kind: CodeStep["kind"];
    live: boolean;
    /** The folder the file is in, when it's another than the main one (a step's `root`). */ root?: string;
  } | null;
  /** The person asked for a file (clicked it in a step): opens whatever follow says. `diff`: showing what changed. */
  open?: { n: number; file: string; line?: number; diff?: boolean; root?: string } | null;
  /** The harness is working (the tree and the tabs show it; files it changes reload by themselves). */
  busy?: boolean;
  /** More folders of the project (a project can have several, like an editor's workspace): each is a part of its own
   *  in the side bar, under the main one. And the files kept from the model (patterns, like a .gitignore's): they
   *  have a small lock in the trees. */
  folders?: { path: string; name?: string }[];
  hide?: string[];
  /** A project's office (projects/Office.tsx), a tab of the side bar: what it shows, and the count on its icon. */
  office?: { view: (shown: boolean) => ReactNode; badge: number };
  /** The chat. */
  children: ReactNode;
}

const SIDE_W = 250,
  CHAT_W = 420;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), n));
/** What the chat is doing to a file: the word on its tab, and the tooltip of its row in the tree (keys). */
const DOING: Partial<Record<CodeStep["kind"], string>> = {
  edit: "codeSpace.doing.edit",
  write: "codeSpace.doing.write",
  read: "codeSpace.doing.read",
  search: "codeSpace.doing.search",
};
const LIVE: Partial<Record<CodeStep["kind"], string>> = {
  edit: "codeSpace.live.edit",
  write: "codeSpace.live.write",
  read: "codeSpace.live.read",
  search: "codeSpace.live.search",
};
/** Kinds of file that are never text: follow doesn't open them. */
const NOT_TEXT =
  /\.(png|jpe?g|gif|webp|ico|bmp|avif|pdf|zip|gz|tgz|7z|rar|exe|dll|so|dylib|woff2?|ttf|otf|mp[34]|mov|webm|wav|ogg|bin|db|sqlite3?|lockb|node|wasm)$/i;
const NEW_DOC: Doc = { state: "loading", mtime: 0, size: 0, lang: "", dirty: false };

export function CodeSpace({
  folder,
  onFolder,
  locked,
  named,
  activity,
  open,
  busy,
  folders,
  hide,
  office,
  children,
}: CodeSpaceProps) {
  const { t } = useTranslation("code");
  /** A tooltip with the command's key, when it has one. */
  const withKey = (tip: string, command: string) => {
    const k = keysOf(command)[0];
    return k ? t("codeSpace.withKey", { tip, key: label(k) }) : tip;
  };
  const rootEl = useRef<HTMLDivElement>(null),
    findEl = useRef<HTMLInputElement>(null);
  // ---- How it's laid out (remembered in the browser) ----
  const [sideW, setSideW] = useState(() => kept.get("code-side-w", SIDE_W));
  const [chatW, setChatW] = useState(() => kept.get("code-chat-w", CHAT_W));
  const [rail, setRail] = useState(() => kept.get("code-side-rail", false));
  const [rootW, setRootW] = useState(1200);
  /** In a narrow space the side bar is a rail, and lies over the editor when asked for. */
  const [peek, setPeek] = useState(false);
  const [follow, setFollow] = useState(() => kept.get("code-follow", true));
  /** Follow is on, but the person went elsewhere while the harness works. */
  const [paused, setPaused] = useState(false);
  const [picking, setPicking] = useState(false);
  const [info, setInfo] = useState<CodeInfo | null>(null);
  const [note, setNote] = useState<{ text: string; n: number; ok?: boolean } | null>(null);
  // ---- The open files ----
  const [space, setSpace] = useState<Space>(EMPTY);
  const [docs, setDocs] = useState<Record<string, Doc>>({});
  // (Outside React's state: it changes on every key and mouse move of a selection. cursorPos.tsx.)
  const [cursorAt] = useState(() => new CursorStore());
  const cursor = useSettledCursor(cursorAt);
  const [git, setGit] = useState<GitState | null>(null);
  const [gitN, setGitN] = useState(0);
  /** Whether changes on disk reach the page ("off": the server isn't answering; it's asked again by itself). */
  const [link, setLink] = useState<"" | "on" | "off">("");
  const [query, setQuery] = useState("");
  const [foundAt, setFoundAt] = useState(0);
  const [indexed, setIndexed] = useState(false);
  const [indexN, setIndexN] = useState(0);
  const [editors, setEditors] = useState<Editors | null>(null);
  /** The folder whose tabs from last time are back (only then are the tabs kept again). */
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const tree = useTree(folder);
  const index = useFileIndex(folder, indexed, indexN);
  const tabs = useMemo(() => tabsOf(space), [space]);
  const active = activeOf(space);
  const activeTab = tabs.find((t) => t.path === active);

  const editorsP = useRef<Promise<Editors> | null>(null),
    ed = useRef<Editors | null>(null);
  /** Each open file's text as it is on disk (what the editor's is compared with when the disk changes). */
  const texts = useRef(new Map<string, string>());
  const want = useRef<{ path: string; line: number; point: boolean } | null>(null),
    wantFocus = useRef(""),
    diffSeen = useRef(new Set<string>());
  const timers = useRef(new Map<string, number>()),
    noteN = useRef(0);
  const now = useRef({ folder, space, tabs, docs, follow, paused, busy, activity });
  now.current = { folder, space, tabs, docs, follow, paused, busy, activity };
  // ---- The project's other folders: a file of one is named with the folder in front ("[name]/src/app.ts") ----
  const extras = useMemo<ExtraRoot[]>(() => {
    const same = (a: string, b: string) =>
        a.replace(/[\\/]+$/, "").toLowerCase() === b.replace(/[\\/]+$/, "").toLowerCase(),
      used = new Set<string>();
    return (folder ? folders || [] : [])
      .filter((f) => f?.path && !same(f.path, folder!))
      .map((f) => {
        const base = f.name || folderName(f.path);
        let name = base,
          n = 2;
        while (used.has(name.toLowerCase())) name = `${base} ${n++}`;
        used.add(name.toLowerCase());
        return { path: f.path, name, prefix: `[${name}]/` };
      });
  }, [folders, folder]);
  const extrasNow = useRef(extras);
  extrasNow.current = extras;
  /** Which folder a file is in, and its path there. */
  const where = useCallback((path: string) => {
    const x = extrasNow.current.find((r) => path.startsWith(r.prefix));
    return x
      ? { root: x.path, rel: path.slice(x.prefix.length), prefix: x.prefix }
      : { root: now.current.folder || "", rel: path, prefix: "" };
  }, []);
  /** A file as a step names it (with the folder it's in, when that's another than the main one), as it's named here;
   *  null when it's in none of the folders. */
  const pathOf = useCallback((file: string, root?: string) => {
    const main = now.current.folder;
    if (!main) return null;
    const same = (a: string, b: string) =>
      a
        .replace(/[\\/]+$/, "")
        .replace(/\\/g, "/")
        .toLowerCase() ===
      b
        .replace(/[\\/]+$/, "")
        .replace(/\\/g, "/")
        .toLowerCase();
    const x = root ? extrasNow.current.find((r) => same(r.path, root)) : undefined;
    if (x) {
      const f = file.replace(/\\/g, "/"),
        named = `${folderName(x.path)}/`;
      return (
        x.prefix +
        (f.startsWith(`${x.name}/`)
          ? f.slice(x.name.length + 1)
          : f.startsWith(named)
            ? f.slice(named.length)
            : (inFolder(x.path, file) ?? f))
      );
    }
    const own = inFolder(main, file);
    if (own != null) return own;
    for (const r of extrasNow.current) {
      const p = inFolder(r.path, file);
      if (p != null) return r.prefix + p;
    }
    return null;
  }, []);
  const [extraGit, setExtraGit] = useState<Record<string, Map<string, GitMark>>>({});
  const [extraFiles, setExtraFiles] = useState<Record<string, string[]>>({});
  const [mainOpen, setMainOpen] = useState(true);
  const isHidden = useMemo(() => (hide?.length ? hiddenBy(hide) : undefined), [hide]);
  const hiddenNow = useRef(isHidden);
  hiddenNow.current = isHidden;
  const allFiles = useMemo(() => {
    const more = Object.entries(extraFiles).flatMap(([prefix, files]) => files.map((f) => prefix + f));
    return more.length ? [...index.files, ...more] : index.files;
  }, [index.files, extraFiles]);
  const hits = useMemo(() => findFiles(query, allFiles), [query, allFiles]);
  // Go to a file (Ctrl+P) lists what's found so far, and more as the folder is looked through.
  const filesNow = useRef(allFiles),
    quickOpen = useRef(false);
  filesNow.current = allFiles;
  useEffect(() => {
    if (quickOpen.current) repick();
  }, [allFiles]);

  const revs = useRef(new Map<string, number>()),
    revN = useRef(0);
  /** A number that changes a moment after files of the folder changed (a page's preview is loaded again). */
  const [siteN, setSiteN] = useState(0);
  const say = useCallback((text: string, ok?: boolean) => {
    const n = ++noteN.current;
    setNote({ text, n, ok });
    window.setTimeout(() => setNote((x) => (x?.n === n ? null : x)), 7000);
  }, []);
  const patch = useCallback(
    (path: string, p: Partial<Doc>) => setDocs((d) => (d[path] ? { ...d, [path]: { ...d[path], ...p } } : d)),
    [],
  );
  const fn = useRef({
    took: () => {},
    display: (_path: string) => {},
    say: (_text: string, _ok?: boolean) => {},
    typed: (_path: string) => {},
    openAt: (_path: string, _at?: { line: number; col?: number; endCol?: number }) => {},
    jumped: (_path: string, _from: { line: number; col: number }) => {},
  });
  // ---- The side bar's tabs: the one shown (remembered), those opened so far (they keep what's in them), their counts ----
  // (The office is a project's: a code view without one shows the files instead.)
  const sideTabs = office ? SIDE_TABS : SIDE_TABS.filter((x) => x.id !== "office");
  const [pickedTab, setSideTab] = useState(() => {
    const t = kept.get("code-side-tab", "files");
    return SIDE_TABS.some((x) => x.id === t) ? t : "files";
  });
  // (Problems is there from the start, so the count on its tab is.)
  const sideTab = sideTabs.some((x) => x.id === pickedTab) ? pickedTab : "files";
  const [sideSeen, setSideSeen] = useState<string[]>(["problems"]);
  const [badges, setBadges] = useState<Record<string, number>>({});
  useEffect(() => {
    setSideSeen((s) => (s.includes(sideTab) ? s : [...s, sideTab]));
  }, [sideTab]);
  /** A number that changes when what a language server shows in the status bar does. */
  const [lspN, setLspN] = useState(0);
  /** The editor: fetched and made when the first file is opened. */
  const getEditors = useCallback(
    () =>
      (editorsP.current ??= import("./cm").then((m) => {
        const hooks: EditorHooks = {
          // (A file changed while it isn't shown, by a rename or a replace in all files, is saved by itself too.)
          onDirty: (path, dirty) => {
            patch(path, { dirty });
            if (dirty) fn.current.typed(path);
            if (dirty)
              setSpace((s) =>
                tabsOf(s).some((t) => t.path === path && t.preview)
                  ? mapTabs(s, (t) => (t.path === path ? { ...t, preview: false } : t))
                  : s,
              );
          },
          onCursor: (path, line, col, sel) => cursorAt.set(path, line, col, sel),
          onType: (path) => {
            fn.current.took();
            fn.current.typed(path);
          },
          // (What's shown beside the text is made again a moment after the last change.)
          onChange: (path) => {
            clearTimeout(revs.current.get(path));
            revs.current.set(
              path,
              window.setTimeout(() => {
                revs.current.delete(path);
                patch(path, { rev: ++revN.current });
              }, 120),
            );
          },
          onFocus: (path) =>
            setSpace((s) => {
              const g = groupOf(s, path);
              return g && g.id !== s.focus ? { ...s, focus: g.id } : s;
            }),
          locate: (path) => {
            if (!now.current.folder || path.startsWith("git:") || path.startsWith("web:")) return null;
            const w = where(path);
            return { root: w.root, rel: w.rel };
          },
          nameOf: (abs) => pathOf(abs),
          display: (path) => fn.current.display(path),
          openAt: (path, at) => fn.current.openAt(path, at),
          onLsp: () => setLspN((n) => n + 1),
          say: (text, ok) => fn.current.say(text, ok),
          hidden: (path) => !!hiddenNow.current?.(where(path).rel),
          onJump: (path, from) => fn.current.jumped(path, from),
        };
        const e = m.createEditors(hooks);
        ed.current = e;
        setEditors(e);
        return e;
      })),
    [patch, where, pathOf],
  );
  // The language servers end with the view.
  useEffect(
    () => () => {
      ed.current?.destroy();
    },
    [],
  );

  /** Takes a tab away (without asking), and goes to the one beside it, or to `backTo`. */
  const dropTab = useCallback(
    (path: string, backTo?: string | null) => setSpace((s) => removeTab(s, path, backTo)),
    [],
  );
  /** Reads a file into its tab. `quiet`: a tab from last time, dropped if the file can't be read; `auto`: opened by
   *  follow, dropped if it isn't text (going back to the tab given). */
  const loadDoc = useCallback(
    async (tab: Tab, o: { quiet?: boolean; auto?: string | null } = {}) => {
      const root = now.current.folder,
        path = tab.path;
      if (!root) return;
      setDocs((d) => ({ ...d, [path]: NEW_DOC }));
      const still = () => now.current.folder === root && now.current.tabs.some((t) => t.path === path);
      try {
        // The pages' preview reads nothing here; a picture only needs its size and when it changed.
        if (tab.web) return setDocs((d) => ({ ...d, [path]: { ...NEW_DOC, state: "web" } }));
        if (isImage(path)) {
          const f = await getFile(where(path).root, where(path).rel);
          if (still()) setDocs((d) => ({ ...d, [path]: { ...NEW_DOC, state: "image", mtime: f.mtime, size: f.size } }));
          return;
        }
        if (tab.at) {
          // A file as a commit left it, against how it was before.
          const [f, e] = await Promise.all([
            getShow(where(tab.at.file).root, where(tab.at.file).rel, tab.at.rev),
            getEditors(),
          ]);
          if (!still()) return;
          if (f.binary) return setDocs((d) => ({ ...d, [path]: { ...NEW_DOC, state: "binary" } }));
          const lang = e.set(path, f.text ?? "", { name: tab.at.file, readOnly: true });
          return setDocs((d) => ({
            ...d,
            [path]: { ...NEW_DOC, state: "ready", lang, readOnly: true, head: f.before ?? "" },
          }));
        }
        const [f, e] = await Promise.all([getFile(where(path).root, where(path).rel), getEditors()]);
        if (!still()) return;
        if (f.text == null) {
          if (o.auto !== undefined || o.quiet) return dropTab(path, o.auto);
          return setDocs((d) => ({
            ...d,
            [path]: { ...NEW_DOC, state: f.tooBig ? "big" : "binary", mtime: f.mtime, size: f.size },
          }));
        }
        texts.current.set(path, f.text);
        const lang = e.set(path, f.text);
        setDocs((d) => ({
          ...d,
          [path]: { ...NEW_DOC, state: "ready", mtime: f.mtime, size: f.size, head: f.head, lang },
        }));
      } catch (e) {
        if (now.current.folder !== root) return;
        // (A tab from last time whose file is gone just goes; but not while the server is merely away for a moment.)
        if (o.auto !== undefined || (o.quiet && !(unreachable(e) || /^5\d\d /.test((e as Error).message || ""))))
          dropTab(path, o.auto);
        else setDocs((d) => (d[path] ? { ...d, [path]: { ...NEW_DOC, state: "error", error: friendly(e) } } : d));
      }
    },
    [getEditors, dropTab],
  );

  /** Opens a file in a tab of the group the person was in last (or goes to its tab, wherever it is). `pin`: to stay;
   *  without it, it takes the place of the tab that is only being looked at. `auto`: follow did it (the person stays
   *  in the group they're in). */
  const openFile = useCallback(
    (
      path: string,
      o: {
        pin?: boolean;
        line?: number;
        diff?: boolean;
        auto?: boolean;
        focus?: boolean;
        at?: Tab["at"];
        web?: Tab["web"];
        group?: string;
      } = {},
    ) => {
      const { space: s, docs: ds } = now.current;
      const had = tabsOf(s).find((t) => t.path === path);
      if (o.line) want.current = { path, line: o.line, point: true };
      if (o.focus) wantFocus.current = path;
      if (had) {
        setSpace((x) =>
          activate(
            mapTabs(x, (t) => (t.path === path ? { ...t, preview: t.preview && !o.pin, diff: o.diff ?? t.diff } : t)),
            path,
            !o.auto,
          ),
        );
        // Shown already: the line and the keyboard go there at once.
        if (ed.current?.shown(path)) {
          if (o.line && want.current?.path === path) {
            want.current = null;
            ed.current.reveal(path, o.line, true);
          }
          if (o.focus) {
            wantFocus.current = "";
            ed.current.focus(path);
          }
        }
        if (ds[path]?.state === "error") loadDoc(had);
      } else {
        const tab: Tab = { path, preview: !o.pin, diff: o.diff, at: o.at, web: o.web };
        const back = focusedOf(s)?.active ?? null;
        setSpace((x) =>
          tabsOf(x).some((t) => t.path === path)
            ? x
            : addTab(x, tab, { group: o.group, busy: (p) => !!now.current.docs[p]?.dirty, focus: !o.auto }),
        );
        loadDoc(tab, o.auto ? { auto: back } : {});
      }
      setPeek(false);
    },
    [loadDoc],
  );
  const closeTab = useCallback(
    async (path: string) => {
      if (
        now.current.docs[path]?.dirty &&
        !(await askConfirm({
          ask: t("codeSpace.close.confirm", { file: baseName(path) }),
          ok: t("codeSpace.close.ok"),
          danger: true,
        }))
      )
        return;
      dropTab(path);
    },
    [dropTab],
  );
  // A file whose tab is gone is forgotten.
  useEffect(() => {
    const openNow = new Set(tabs.map((t) => t.path));
    setDocs((d) =>
      Object.keys(d).every((k) => openNow.has(k))
        ? d
        : Object.fromEntries(Object.entries(d).filter(([k]) => openNow.has(k))),
    );
    for (const k of [...texts.current.keys()]) if (!openNow.has(k)) texts.current.delete(k);
    for (const k of Object.keys(now.current.docs))
      if (!openNow.has(k)) {
        ed.current?.drop(k);
        diffSeen.current.delete(k);
      }
  }, [tabs]);

  // ---- Another folder: everything starts over, with the tabs it had last time ----
  useEffect(() => {
    for (const k of Object.keys(now.current.docs)) ed.current?.drop(k);
    texts.current.clear();
    diffSeen.current.clear();
    want.current = null;
    const next: Space = folder ? fromKept(kept.get<unknown>(`code-panes:${folder}`, null)) : EMPTY;
    now.current = { ...now.current, folder, space: next, tabs: tabsOf(next) };
    setSpace(next);
    setDocs({});
    setGit(null);
    setQuery("");
    setLink("");
    setIndexed(false);
    setPaused(false);
    for (const t of tabsOf(next)) loadDoc(t, { quiet: true });
    setLoadedFor(folder);
    getInfo()
      .then(setInfo)
      .catch(() => {
        /* the recent folders just aren't listed */
      });
  }, [folder, loadDoc]);
  useEffect(() => {
    if (!folder || loadedFor !== folder) return;
    kept.set(`code-panes:${folder}`, keptOf(space.root));
  }, [folder, loadedFor, space]);

  // ---- Saving ----
  const save = useCallback(
    async (path: string | null = activeOf(now.current.space), overwrite = false) => {
      const root = now.current.folder,
        doc = path ? now.current.docs[path] : undefined,
        e = ed.current;
      if (
        !root ||
        !path ||
        !doc ||
        doc.readOnly ||
        doc.state !== "ready" ||
        !e ||
        doc.saving ||
        (!doc.dirty && !overwrite && !doc.gone)
      )
        return;
      patch(path, { saving: true });
      // (Formatted first when Settings says so: ext/format.ts. When that fails, the file is saved as it is, with a note.)
      if (autoSave().format) {
        const note = await import("./ext/format").then(
          (m) => m.formatForSave(path, where(path), e),
          (err) => t("codeSpace.format.error", { error: friendly(err) }),
        );
        if (note) say(note);
      }
      if (e.docText(path) == null) return patch(path, { saving: false });
      const text = e.text(path);
      try {
        const r = await saveFile(
          where(path).root,
          where(path).rel,
          text,
          overwrite || doc.gone ? undefined : doc.mtime,
        );
        if ("conflict" in r) return patch(path, { saving: false, conflict: true });
        texts.current.set(path, text);
        e.saved(path, text);
        gitMoved();
        patch(path, {
          saving: false,
          mtime: r.mtime,
          conflict: false,
          stale: undefined,
          gone: false,
          size: new Blob([text]).size,
        });
      } catch (err) {
        patch(path, { saving: false });
        say(t("codeSpace.save.error", { file: baseName(path), error: friendly(err) }));
      }
    },
    [patch, say, t],
  );
  /** The file changed on disk (or might have): if it's the same as here, nothing; if nothing is unsaved here (or
   *  `force`), its new text goes in where it differs and those lines light up; else the person is asked. */
  const disk = useCallback(
    async (path: string, force = false) => {
      const root = now.current.folder,
        first0 = now.current.docs[path];
      if (!root || !first0 || first0.readOnly || first0.state === "web") return;
      if (first0.saving) {
        window.setTimeout(() => disk(path, force), 200);
        return;
      } // (our own save: wait for its answer)
      let f;
      try {
        f = await getFile(where(path).root, where(path).rel);
      } catch (e) {
        if (force) say(t("codeSpace.read.error", { file: baseName(path), error: friendly(e) }));
        return;
      }
      const doc = now.current.docs[path],
        e = ed.current;
      if (!doc || now.current.folder !== root || doc.state === "loading") return;
      if (doc.saving) {
        window.setTimeout(() => disk(path, force), 200);
        return;
      }
      if (doc.state === "image") return patch(path, { mtime: f.mtime, size: f.size, gone: false });
      if (f.text == null) {
        if (doc.state !== "ready") patch(path, { state: f.tooBig ? "big" : "binary", size: f.size });
        return;
      }
      if (doc.state !== "ready" || !e || !e.has(path)) {
        if (!e) return;
        texts.current.set(path, f.text);
        return patch(path, {
          state: "ready",
          error: undefined,
          lang: e.set(path, f.text),
          mtime: f.mtime,
          size: f.size,
          head: f.head,
          dirty: false,
        });
      }
      if (f.text === texts.current.get(path) && !force)
        return patch(path, { mtime: f.mtime, head: f.head, gone: false, stale: undefined });
      if (doc.dirty && !force)
        return patch(path, { stale: { text: f.text, mtime: f.mtime, head: f.head }, gone: false });
      texts.current.set(path, f.text);
      const first = e.replace(path, f.text, true);
      patch(path, {
        mtime: f.mtime,
        size: f.size,
        head: f.head,
        stale: undefined,
        conflict: false,
        gone: false,
        dirty: false,
      });
      // Following: the view goes to where it changed.
      const s = now.current;
      if (first && s.follow && !s.paused && s.busy && e.shown(path)) e.reveal(path, first, false);
    },
    [patch, say, t],
  );
  const keepMine = useCallback(
    (path: string) => {
      const st = now.current.docs[path]?.stale;
      if (!st) return;
      texts.current.set(path, st.text);
      ed.current?.saved(path, st.text);
      patch(path, { stale: undefined, mtime: st.mtime, head: st.head });
    },
    [patch],
  );

  // ---- Git, and what happens on disk ----
  const refreshGit = useCallback(() => {
    const root = now.current.folder;
    if (root)
      getGit(root)
        .then((g) => {
          if (now.current.folder === root) {
            setGit(g);
            setGitN((n) => n + 1);
            gitMoved();
          }
        })
        .catch(() => {
          /* no marks then */
        });
  }, []);
  const treeRef = useRef(tree);
  treeRef.current = tree;
  useEffect(() => {
    if (!folder) return;
    refreshGit();
    let es: Events,
      was = false,
      bump = 0,
      again = 0,
      over = false,
      tries = 0,
      site = 0;
    const soon = (path: string) => {
      clearTimeout(timers.current.get(path));
      timers.current.set(
        path,
        window.setTimeout(() => {
          timers.current.delete(path);
          disk(path);
        }, 70),
      );
    };
    // The stream ends when the server starts again (or the folder is gone): it's asked for anew until it's back. (The
    // browser only tries again by itself when the connection broke, not when the server said no.)
    const listen = () => {
      es = sharedEvents(watchUrl(folder));
      es.onmessage = heard;
      es.onerror = () => {
        setLink("off");
        es.close();
        clearTimeout(again);
        if (!over) again = window.setTimeout(listen, Math.min(10000, 1000 * ++tries));
      };
    };
    const heard = (m: { data: string }) => {
      let ev: WatchEvent;
      try {
        ev = JSON.parse(m.data);
      } catch {
        return;
      }
      const open = now.current.tabs.filter((t) => !t.at && !t.web);
      if (ev.type === "ready") {
        setLink("on");
        tries = 0;
        // Back after the server was away: things may have changed meanwhile.
        if (was) {
          treeRef.current.refresh();
          refreshGit();
          for (const t of open) soon(t.path);
        }
        was = true;
      } else if (ev.type === "git") {
        refreshGit();
        for (const t of open) soon(t.path);
      } else if (ev.type === "change") {
        const { path, kind, dir } = ev;
        treeRef.current.changed(path, kind, dir);
        ed.current?.lspTouched(dir ? undefined : [{ path, kind }]);
        if (!dir) {
          clearTimeout(site);
          site = window.setTimeout(() => setSiteN((n) => n + 1), 350);
        }
        if (kind !== "change") {
          clearTimeout(bump);
          bump = window.setTimeout(() => setIndexN((n) => n + 1), 600);
        }
        for (const t of open) {
          if (t.path === path && !dir) {
            if (kind === "remove") {
              clearTimeout(timers.current.get(path));
              patch(path, { gone: true });
            } else soon(path);
          } else if (dir && kind === "remove" && t.path.startsWith(`${path}/`)) patch(t.path, { gone: true });
        }
      }
    };
    listen();
    return () => {
      over = true;
      es.close();
      clearTimeout(again);
      clearTimeout(bump);
      clearTimeout(site);
      for (const t of timers.current.values()) clearTimeout(t);
      timers.current.clear();
    };
  }, [folder, disk, patch, refreshGit]);
  const gitMap = useMemo(() => {
    const m = new Map<string, GitMark>((git?.repo ? git.changes : []).map((c) => [c.path.replace(/\/+$/, ""), c.git]));
    for (const [prefix, marks] of Object.entries(extraGit)) for (const [p, g] of marks) m.set(prefix + p, g);
    return m;
  }, [git, extraGit]);
  // A file of another folder changed on disk (that folder's part of the side bar says so), or all of them may have.
  const extraDisk = useCallback(
    (path: string, kind: "add" | "change" | "remove", dir: boolean) => {
      ed.current?.lspTouched(dir ? undefined : [{ path, kind }]);
      for (const t of now.current.tabs) {
        if (t.at || t.web) continue;
        if (t.path === path && !dir) {
          clearTimeout(timers.current.get(path));
          if (kind === "remove") patch(path, { gone: true });
          else
            timers.current.set(
              path,
              window.setTimeout(() => {
                timers.current.delete(path);
                disk(path);
              }, 70),
            );
        } else if (dir && kind === "remove" && t.path.startsWith(`${path}/`)) patch(t.path, { gone: true });
      }
    },
    [disk, patch],
  );
  const extraAll = useCallback(
    (prefix: string) => {
      for (const t of now.current.tabs) if (!t.at && !t.web && t.path.startsWith(prefix)) disk(t.path);
    },
    [disk],
  );
  const gotGit = useCallback(
    (prefix: string, marks: Map<string, GitMark>) => setExtraGit((g) => ({ ...g, [prefix]: marks })),
    [],
  );
  const gotFiles = useCallback(
    (prefix: string, files: string[]) =>
      setExtraFiles((f) =>
        f[prefix] === files || (!files.length && !f[prefix]?.length) ? f : { ...f, [prefix]: files },
      ),
    [],
  );
  const gitDirs = useMemo(() => {
    const m = new Map<string, GitMark>();
    for (const [p, g] of gitMap)
      for (const u of parentsOf(p)) if (m.get(u) !== "M") m.set(u, g === "A" && !m.has(u) ? "A" : "M");
    return m;
  }, [gitMap]);
  /** What a file is compared with for "Changes": git's last commit; nothing ("") for a new file; null: nothing to show. */
  const originalOf = useCallback(
    (path: string): string | null => {
      const head = docs[path]?.head;
      if (head != null) return head;
      return gitMap.get(path) === "A" || parentsOf(path).some((u) => gitMap.get(u) === "A") ? "" : null;
    },
    [docs, gitMap],
  );
  // The marks beside the lines that differ from the last commit.
  useEffect(() => {
    if (editors)
      for (const t of tabs) if (!t.at && docs[t.path]?.state === "ready") editors.head(t.path, originalOf(t.path));
  }, [editors, tabs, docs, originalOf]);

  // ---- Follow: the editor goes where the harness is, until the person goes elsewhere ----
  const took = useCallback(() => {
    const s = now.current;
    if (s.follow && !s.paused && (s.busy || s.activity?.live)) setPaused(true);
  }, []);
  /** Opens a file to stay and goes to a place in it (what the side bar's tabs and the editor's parts ask for). */
  const openAt = useCallback(
    (path: string, at?: { line: number; col?: number; endCol?: number }) => {
      took();
      openFile(path, { pin: true, focus: true, line: at?.line });
      if (!at?.col) return;
      let n = 0;
      const t = window.setInterval(() => {
        if (ed.current?.select(path, at.line, at.col, at.endCol) || ++n > 80) clearInterval(t);
      }, 50);
    },
    [openFile, took],
  );
  // ---- Saving by itself (Settings → Code editor → Saving; autosave.ts) ----
  /** Saves a file's changes if nothing stands against it (one that changed on disk meanwhile is the person's to settle). */
  const saveQuietly = useCallback(
    (path: string) => {
      const d = now.current.docs[path];
      if (d?.dirty && !d.stale && !d.conflict && !d.gone && !d.readOnly) save(path);
    },
    [save],
  );
  const saveTimers = useRef(new Map<string, number>());
  const typed = useCallback(
    (path: string) => {
      const s = autoSave();
      clearTimeout(saveTimers.current.get(path));
      if (s.mode === "delay")
        saveTimers.current.set(
          path,
          window.setTimeout(() => {
            saveTimers.current.delete(path);
            saveQuietly(path);
          }, s.delay),
        );
    },
    [saveQuietly],
  );
  // "When I leave the file": the keyboard went out of a file's text, or the window lost it.
  useEffect(() => {
    const el = rootEl.current;
    const all = () => {
      if (autoSave().mode === "leave") for (const t of now.current.tabs) saveQuietly(t.path);
    };
    const out = (e: FocusEvent) => {
      const from = (e.target as HTMLElement).closest?.(".cm-editor");
      if (from && !from.contains(e.relatedTarget as Node | null)) window.setTimeout(all, 0);
    };
    el?.addEventListener("focusout", out);
    window.addEventListener("blur", all);
    return () => {
      el?.removeEventListener("focusout", out);
      window.removeEventListener("blur", all);
      for (const t of saveTimers.current.values()) clearTimeout(t);
    };
  }, [saveQuietly]);
  // (Going to another file in the same editor, by a tab or a key, leaves the one it showed too.)
  const leftFrom = useRef<string | null>(null);
  useEffect(() => {
    const was = leftFrom.current;
    leftFrom.current = active;
    if (was && was !== active && autoSave().mode === "leave") saveQuietly(was);
  }, [active, saveQuietly]);
  // ---- Going back and forward through where the cursor was (navHistory.ts) ----
  /** What follow does by itself while the harness works isn't the person's jumping about. */
  const following = () => {
    const s = now.current;
    return s.follow && !s.paused && !!(s.busy || s.activity?.live);
  };
  const ownFile = (path: string | null): path is string => !!path && !/^(git|web):/.test(path);
  const navGo = useRef((_p: Place) => {});
  const [nav] = useState(
    () =>
      new NavHistory(
        () => {
          const p = activeOf(now.current.space),
            at = ownFile(p) ? ed.current?.place(p) : null;
          return p && at ? { path: p, ...at } : null;
        },
        (p) => navGo.current(p),
      ),
  );
  navGo.current = (p) => {
    took();
    openFile(p.path, { pin: true, focus: true });
    let n = 0;
    const t = window.setInterval(() => {
      if (ed.current?.select(p.path, p.line, p.col) || ++n > 80) {
        clearInterval(t);
        nav.arrived();
      }
    }, 50);
  };
  const jumped = (path: string, from: { line: number; col: number }) => {
    if (ownFile(path) && !following()) nav.left({ path, ...from });
  };
  useEffect(() => {
    nav.clear();
  }, [folder, nav]);
  // Another file in front: where the cursor was in the one before is a place to go back to. And the files opened
  // lately, for Go to a file.
  const navWas = useRef<string | null>(null);
  useEffect(() => {
    const was = navWas.current;
    navWas.current = active;
    if (folder && ownFile(active) && was !== active)
      kept.set(
        `code-recent:${folder}`,
        [active, ...kept.get<string[]>(`code-recent:${folder}`, []).filter((p) => p !== active)].slice(0, 30),
      );
    if (!ownFile(active) || was === active || following()) return;
    const from = ownFile(was) ? ed.current?.place(was) : null;
    nav.switched(from ? { path: was!, ...from } : null, active);
  }, [active, nav]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () =>
      rootEl.current ? mouseNav(rootEl.current, { back: () => nav.back(), forward: () => nav.forward() }) : undefined,
    [nav],
  );
  fn.current = {
    took,
    typed,
    display: (path) => {
      took();
      openFile(path, { pin: true, focus: true });
    },
    say,
    openAt,
    jumped,
  };
  const goTo = useCallback(
    (a: NonNullable<CodeSpaceProps["activity"]>) => {
      const path = pathOf(a.file, a.root);
      if (!path || NOT_TEXT.test(path)) return;
      openFile(path, { line: a.line, auto: true });
    },
    [openFile],
  );
  const actN = activity?.n;
  useEffect(() => {
    if (activity && follow && !paused) goTo(activity);
  }, [actN]); // eslint-disable-line react-hooks/exhaustive-deps
  // A new run starts following again.
  useEffect(() => {
    if (busy) setPaused(false);
  }, [busy]);
  const toggleFollow = () => {
    if (follow && paused) {
      setPaused(false);
      if (activity?.live) goTo(activity);
      return;
    }
    setFollow(!follow);
    kept.set("code-follow", !follow);
    setPaused(false);
    if (!follow && activity?.live) goTo(activity);
  };
  const openN = open?.n;
  useEffect(() => {
    if (!open || !folder) return;
    const path = pathOf(open.file, open.root);
    if (!path) return; // (outside the folder, like the harness's own plan file: not this place's to show)
    took();
    openFile(path, { pin: true, line: open.line, diff: open.diff });
  }, [openN]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveAt = activity?.live && folder ? pathOf(activity.file, activity.root) : null;
  const doing = activity ? t(DOING[activity.kind] || "codeSpace.doing.other") : "";
  const liveLabel = activity ? t(LIVE[activity.kind] || "codeSpace.live.other") : "";
  const live = useMemo(() => (liveAt ? { path: liveAt, label: liveLabel } : null), [liveAt, liveLabel]);

  // ---- The tree's and git's own doings reach the tabs ----
  const renamed = (from: string, to: string) => {
    const move = (p: string) => (p === from ? to : p.startsWith(`${from}/`) ? to + p.slice(from.length) : p);
    for (const t of tabs) {
      const next = move(t.path);
      if (next === t.path) continue;
      ed.current?.rename(t.path, next);
      const text = texts.current.get(t.path);
      if (text != null) {
        texts.current.delete(t.path);
        texts.current.set(next, text);
      }
    }
    setDocs((d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [move(k), v])));
    setSpace((s) =>
      mapGroups(s, (g) => ({
        ...g,
        tabs: g.tabs.map((t) => ({ ...t, path: move(t.path) })),
        active: g.active ? move(g.active) : g.active,
      })),
    );
  };
  const deleted = (path: string) => {
    for (const t of tabs) if (!t.at && !t.web && (t.path === path || t.path.startsWith(`${path}/`))) dropTab(t.path);
  };
  /** What a commit changed in a file: a tab of its own, read-only. */
  const openCommitFile = useCallback(
    (file: string, c: Pick<GitCommit, "id" | "short" | "subject">) => {
      took();
      openFile(`git:${c.short}:${file}`, { diff: true, at: { rev: c.id, short: c.short, file, subject: c.subject } });
    },
    [openFile, took],
  );
  /** What changed in a file since the last commit (a deleted one: as the last commit has it, all taken out). */
  const openChange = useCallback(
    (path: string, mark: GitMark) => {
      const root = now.current.folder;
      took();
      if (mark !== "D" || !root) return openFile(path, { pin: false, diff: true });
      getLog(where(path).root, where(path).rel)
        .then((l) => {
          const c = l.commits[0];
          if (c)
            openFile(`git:deleted:${path}`, {
              diff: true,
              at: { rev: c.id, short: "deleted", file: path, subject: t("codeSpace.deleted.subject") },
            });
          else say(t("codeSpace.deleted.noCommit", { file: baseName(path) }));
        })
        .catch((e) => say(friendly(e)));
    },
    [openFile, took, say, t],
  );

  // ---- Widths: dragged, and kept ----
  useEffect(() => {
    const el = rootEl.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setRootW(el.offsetWidth));
    ro.observe(el);
    setRootW(el.offsetWidth);
    return () => ro.disconnect();
  }, []);
  const editing = tabs.length > 0;
  const mainTree = folder && (
    <FileTree
      root={folder}
      tree={tree}
      active={activeTab?.at || activeTab?.web ? null : active}
      live={live}
      git={gitMap}
      gitDirs={gitDirs}
      locked={isHidden}
      onError={say}
      onRenamed={renamed}
      onDeleted={deleted}
      onOpen={(path, o) => {
        took();
        openFile(path, { pin: o.pin, diff: o.diff, focus: o.pin });
      }}
    />
  );
  const narrow = rootW < 760 && editing;
  const railed = !!folder && (narrow ? !peek : rail);
  /** The chat's width beside the editor: what was asked for, as far as the editor keeps room of its own. */
  const sideShown = railed || narrow ? 45 : sideW + 1;
  const chatShown = clamp(chatW, 280, rootW - sideShown - (groupsOf(space).length > 1 ? 560 : 400));
  const drag = (which: "side" | "chat") => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget,
      x0 = e.clientX,
      total = rootEl.current?.offsetWidth || 1200;
    const w0 = which === "side" ? sideW : chatShown;
    let w = w0;
    el.setPointerCapture(e.pointerId);
    el.classList.add("on");
    const move = (ev: PointerEvent) => {
      w =
        which === "side"
          ? clamp(w0 + ev.clientX - x0, 170, Math.min(520, total - 420))
          : clamp(w0 - (ev.clientX - x0), 280, total - sideShown - 300);
      (which === "side" ? setSideW : setChatW)(w);
    };
    const up = () => {
      el.classList.remove("on");
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      kept.set(which === "side" ? "code-side-w" : "code-chat-w", w);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };
  const resetW = (which: "side" | "chat") => {
    if (which === "side") {
      setSideW(SIDE_W);
      kept.set("code-side-w", SIDE_W);
    } else {
      setChatW(CHAT_W);
      kept.set("code-chat-w", CHAT_W);
    }
  };
  const setRailed = (on: boolean) => {
    if (narrow) setPeek(!on);
    else {
      setRail(on);
      kept.set("code-side-rail", on);
    }
  };

  // ---- Its commands (../commands.ts: the keys are the person's to change) ----
  /** Go to a file (Ctrl+P): the files opened lately first, then the folder's, found by the letters of their names in
   *  order; "name:12" (or "name:12:5") goes to that line, ":12" to a line of the file in front. In the palette's box. */
  const goToFile = () => {
    if (!folder) return;
    setIndexed(true);
    let line = 0,
      col = 0;
    const item = (p: string, recent: boolean): PickItem => {
      const { Icon, tint } = fileKind(baseName(p));
      return {
        value: p,
        label: baseName(p),
        description: dirName(p) || undefined,
        note: recent ? t("codeSpace.goTo.recent") : undefined,
        icon: <Icon className={`cs-ico${tint ? ` t-${tint}` : ""}`} />,
      };
    };
    const find = (query: string): PickItem[] => {
      const m = /^(.*?)(?::(\d+))?(?::(\d+))?$/.exec(query.trim())!;
      const name = m[1].trim();
      line = Number(m[2]) || 0;
      col = Number(m[3]) || 0;
      const cur = activeOf(now.current.space),
        recent = kept.get<string[]>(`code-recent:${folder}`, []).filter((p) => p !== cur),
        files = filesNow.current;
      if (!name) {
        if (line && ownFile(cur))
          return [
            {
              value: cur,
              label: col ? t("codeSpace.goTo.lineColumn", { line, col }) : t("codeSpace.goTo.line", { line }),
              description: baseName(cur),
            },
          ];
        const seen = new Set(recent);
        return [
          ...recent.map((p) => item(p, true)),
          ...files
            .filter((p) => !seen.has(p) && p !== cur)
            .slice(0, Math.max(0, 40 - recent.length))
            .map((p) => item(p, false)),
        ];
      }
      const found = findFiles(name, [...new Set([...recent, ...files])]),
        lately = new Set(recent);
      return [
        ...found.filter((p) => lately.has(p)).map((p) => item(p, true)),
        ...found.filter((p) => !lately.has(p)).map((p) => item(p, false)),
      ];
    };
    quickOpen.current = true;
    pick(t("codeSpace.goTo.placeholder"), [], find).then((it) => {
      quickOpen.current = false;
      if (it?.value) openAt(it.value, line ? { line, col: col || undefined } : undefined);
    });
  };
  /** The tab beside the chosen one in the pane the person is in. */
  const stepTab = (by: number) => {
    const g = focusedOf(space);
    if (!g || g.tabs.length < 2) return;
    const i = g.tabs.findIndex((t) => t.path === g.active),
      next = g.tabs[(i + by + g.tabs.length) % g.tabs.length];
    took();
    setSpace((s) => activate(s, next.path));
    wantFocus.current = next.path;
  };
  const has =
    <T,>(f: () => T) =>
    () =>
      folder ? f() : false;
  /** Shows a tab of the side bar, with the keyboard in its first field. */
  const showSide = (id: string) => {
    setRailed(false);
    setSideTab(id);
    kept.set("code-side-tab", id);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const f = rootEl.current?.querySelector<HTMLElement>(`.cs-pane[data-tab="${id}"] :is(input, textarea)`);
        f?.focus();
        (f as HTMLInputElement | null)?.select?.();
      }),
    );
  };
  const sideRoots = useMemo(
    () => (folder ? [{ path: folder, name: folderName(folder), prefix: "" }, ...extras] : []),
    [folder, extras],
  );
  const withFile = (f: (path: string) => unknown) => () => {
    if (!folder || !active) return false;
    f(active);
  };
  useCommands(rootEl, {
    "code.goToFile": has(goToFile),
    "code.back": has(() => {
      nav.back();
    }),
    "code.forward": has(() => {
      nav.forward();
    }),
    "code.breadcrumbs": has(() => setCrumbsShown(!crumbsShown())),
    "code.save": withFile((p) => save(p)),
    "code.autoSave": has(() => {
      const on = autoSave().mode !== "off";
      setAutoSave({ mode: on ? "off" : "delay" });
      say(on ? t("codeSpace.autoSave.offToast") : t("codeSpace.autoSave.onToast"), true);
    }),
    "code.saveAll": has(() => {
      for (const t of tabs) if (docs[t.path]?.dirty) save(t.path);
    }),
    "code.close": withFile(closeTab),
    "code.closeAll": has(
      () =>
        void (async () => {
          const dirty = tabs.filter((t) => docs[t.path]?.dirty);
          if (
            dirty.length &&
            !(await askConfirm({
              ask:
                dirty.length === 1
                  ? t("codeSpace.closeAll.confirmOne", { file: baseName(dirty[0].path) })
                  : t("codeSpace.closeAll.confirm", { count: dirty.length }),
              ok: t("codeSpace.close.ok"),
              danger: true,
            }))
          )
            return;
          setSpace(EMPTY);
        })(),
    ),
    "code.nextTab": has(() => stepTab(1)),
    "code.prevTab": has(() => stepTab(-1)),
    "code.split": withFile((p) => {
      const g = groupOf(space, p);
      if (g && canSplit(space, p, g.id)) setSpace((s) => moveTab(s, p, { edge: "right", of: g.id }));
      else say(t("codeSpace.split.toast"));
    }),
    "code.changes": withFile((p) => ctx.toggleDiff(p)),
    "code.blame": has(() => {
      const on = !gitPrefs().blame;
      setGitPrefs({ blame: on });
      say(on ? t("codeSpace.blame.onToast") : t("codeSpace.blame.offToast"), true);
    }),
    "code.follow": has(toggleFollow),
    "code.revert": withFile(async (p) => {
      if (
        docs[p]?.dirty &&
        !(await askConfirm({
          ask: t("codeSpace.revert.confirm", { file: baseName(p) }),
          ok: t("common:ask.discard"),
          danger: true,
        }))
      )
        return;
      disk(p, true);
    }),
    "lsp.restart": has(() => {
      ed.current?.lspRestart(active || undefined);
      say(t("codeSpace.lsp.restartToast"));
    }),
    ...Object.fromEntries(sideTabs.map((t) => [t.command, has(() => showSide(t.id))])),
    // Ctrl+B: the files at the left fold away, or come back.
    "view.sidebar": has(() => setRailed(!railed)),
  });
  // The file in front and its selection, for the chats in this view (chatRef.tsx: the reference chip, Alt+K).
  useRefSource(rootEl, {
    folder,
    active: activeTab?.at || activeTab?.web ? null : active,
    ready: !!active && docs[active]?.state === "ready",
    cursor,
    editors,
    roots: sideRoots,
    where,
    pathOf,
    hidden: isHidden,
    openAt,
    say,
  });
  // A click on a line's blame note: Source control's history shows that commit (git-history.tsx goes to it).
  const wantedN = useRef(0);
  useEffect(
    () =>
      onGitPrefs(() => {
        const w = commitWanted();
        if (w && w.n !== wantedN.current && folder && w.root === folder && Date.now() - w.at < 1000) {
          wantedN.current = w.n;
          showSide("git");
        }
      }),
    [folder],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const pickFound = (path: string | undefined) => {
    if (!path) return;
    took();
    setQuery("");
    openFile(path, { pin: true, focus: true });
  };
  const findKeys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setFoundAt((i) => clamp(i + (e.key === "ArrowDown" ? 1 : -1), 0, hits.length - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pickFound(hits[foundAt]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (query) setQuery("");
      else if (active) ed.current?.focus(active);
      else e.currentTarget.blur();
    }
  };

  /** The folder's pages as a browser shows them, at one of its pages: in a pane beside the file's (the one preview
   *  there is goes to that page instead). */
  const openWeb = useCallback(
    (file: string) => {
      const s = now.current.space,
        key = "web:preview",
        from = groupOf(s, file);
      if (tabsOf(s).some((t) => t.path === key))
        return setSpace((x) =>
          activate(
            mapTabs(x, (t) => (t.path === key ? { ...t, web: { path: file } } : t)),
            key,
            false,
          ),
        );
      openFile(key, { pin: true, web: { path: file }, group: from?.id });
      setSpace((x) => {
        const g = groupOf(x, key);
        return g
          ? { ...moveTab(x, key, { edge: "right", of: g.id }), focus: x.focus === g.id && from ? from.id : x.focus }
          : x;
      });
    },
    [openFile],
  );
  const ctx: EditorCtx = {
    root: folder || "",
    siteN,
    at: where,
    /** An SVG's picture or Markdown's reading text beside the text (there or not); a page: its preview pane. */
    togglePreview: (path) => {
      const kind = previewOf(path);
      if (kind === "html") openWeb(path);
      else if (kind)
        setSpace((s) => mapTabs(s, (t) => (t.path === path ? { ...t, side: !(t.side ?? kind === "svg") } : t)));
    },
    webAt: (key, path) =>
      setSpace((s) =>
        tabsOf(s).some((t) => t.path === key && t.web && t.web.path !== path)
          ? mapTabs(s, (t) => (t.path === key ? { ...t, web: { path } } : t))
          : s,
      ),
    sized: (path, w, h) => {
      const d = now.current.docs[path]?.dims;
      if (!d || d.w !== w || d.h !== h) patch(path, { dims: { w, h } });
    },
    space,
    docs,
    editors,
    liveAt,
    doing,
    marks: gitMap,
    originalOf,
    want,
    wantFocus,
    diffSeen,
    activate: (path) => {
      if (groupOf(space, path)?.active !== path) took();
      setSpace((s) => activate(s, path));
    },
    close: closeTab,
    pin: (path) => setSpace((s) => mapTabs(s, (t) => (t.path === path ? { ...t, preview: false } : t))),
    toggleDiff: (path) =>
      setSpace((s) => mapTabs(s, (t) => (t.path === path ? { ...t, diff: !t.diff, preview: false } : t))),
    focusGroup: (id) => {
      if (space.focus !== id) took();
      setSpace((s) => (s.focus === id ? s : { ...s, focus: id }));
    },
    move: (path, to) => setSpace((s) => moveTab(s, path, to)),
    resize: (split, i, at) => setSpace((s) => resize(s, split, i, at)),
    evenOut: (split, i) => setSpace((s) => evenOut(s, split, i)),
    closeOthers: (path) => setSpace((s) => keepOnly(s, path, (t) => !!docs[t.path]?.dirty)),
    save: (path, overwrite) => {
      save(path, overwrite);
    },
    reload: (path) => {
      disk(path, true);
    },
    keepMine,
    drop: dropTab,
    retry: (path) => {
      const t = tabs.find((x) => x.path === path);
      if (t) loadDoc(t);
    },
    cursor: cursorAt,
    openAt: (path) => openAt(path),
  };
  const doc = active ? docs[active] : undefined;
  void lspN;
  const lspInfo = active && editors && doc?.state === "ready" && !doc.readOnly ? editors.lspInfo(active) : null;
  const followBtn = (
    <button
      type="button"
      className={`icon-btn cs-follow${follow ? (paused ? " paused" : " on") : ""}`}
      onClick={toggleFollow}
      aria-pressed={follow}
      title={
        !follow
          ? t("codeSpace.follow.startTip")
          : paused
            ? t("codeSpace.follow.resumeTip")
            : t("codeSpace.follow.stopTip")
      }
    >
      {!follow ? <LocateOff /> : paused ? <Locate /> : <LocateFixed />}
    </button>
  );
  const changes = git?.repo ? git.changes.length : 0;
  const shownPath = activeTab?.web?.path || activeTab?.at?.file || active || "";

  return (
    <div
      ref={rootEl}
      className={`cs${editing ? " editing" : ""}${railed ? " railed" : ""}${narrow && peek ? " peek" : ""}${busy ? " busy" : ""}`}
      style={{ "--cs-side": `${sideW}px`, "--cs-chat": `${chatShown}px` } as React.CSSProperties}
    >
      <AskBridge />
      {railed ? (
        <nav className="cs-rail" aria-label={t("codeSpace.filesAria")}>
          <button type="button" className="icon-btn" title={t("codeSpace.expandTip")} onClick={() => setRailed(false)}>
            <PanelLeftOpen />
          </button>
          <button
            type="button"
            className="icon-btn"
            title={withKey(t("codeSpace.goTo.tip"), "code.goToFile")}
            onClick={goToFile}
          >
            <Search />
          </button>
          {followBtn}
          {busy && (
            <span className="cs-rail-busy" title={t("codeSpace.workingTip")}>
              <LoaderCircle className="spin" />
            </span>
          )}
        </nav>
      ) : (
        <nav className="cs-side" aria-label={t("codeSpace.filesAria")}>
          {!folder ? (
            <div className="cs-start">
              <FolderOpen className="cs-start-ico" />
              <b>{t("codeSpace.start.title")}</b>
              <p>{locked ? t("codeSpace.start.locked") : t("codeSpace.start.empty")}</p>
              {!locked && (
                <button type="button" className="btn primary" onClick={() => setPicking(true)}>
                  <Folder /> {t("codeSpace.start.open")}
                </button>
              )}
              {!locked && !!info?.recent.length && (
                <div className="cs-recent">
                  <div className="menu-head">{t("codeSpace.start.recent")}</div>
                  {info.recent.slice(0, 6).map((r) => (
                    <button type="button" key={r} className="cs-recent-row" title={r} onClick={() => onFolder(r)}>
                      <Folder />
                      <span>
                        <b>{baseName(r)}</b>
                        <small>{r}</small>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* (The folder's name, unless the page's head already says it: a project named as its folder.) */}
              {!(locked && named && named.trim().toLowerCase() === folderName(folder).toLowerCase()) && (
                <div className="cs-side-top">
                  {locked ? (
                    <span className="cs-folder" title={`${folder}\n${t("codeSpace.folder.lockedTip")}`}>
                      <Folder />
                      <b>{folderName(folder)}</b>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="cs-folder"
                      title={`${folder}\n${t("codeSpace.folder.changeTip")}`}
                      onClick={() => setPicking(true)}
                    >
                      <Folder />
                      <b>{folderName(folder)}</b>
                      <ChevronDown />
                    </button>
                  )}
                </div>
              )}
              <div className="cs-side-strip">
                <div className="cs-side-tabs" role="tablist" aria-label={t("codeSpace.sideAria")}>
                  {sideTabs.map((x) => {
                    const n = x.id === "git" ? changes : x.id === "office" ? office!.badge : badges[x.id] || 0;
                    return (
                      <button
                        type="button"
                        key={x.id}
                        role="tab"
                        aria-selected={sideTab === x.id}
                        className={`cs-side-tab${sideTab === x.id ? " on" : ""}`}
                        title={withKey(t(x.name), x.command)}
                        onClick={() => showSide(x.id)}
                      >
                        <x.icon />
                        {n > 0 && <b>{n > 99 ? "99+" : n}</b>}
                      </button>
                    );
                  })}
                </div>
                <div className="cs-side-acts">
                  {busy && (
                    <span className="cs-working" title={t("codeSpace.workingTip")}>
                      <LoaderCircle className="spin" />
                    </span>
                  )}
                  <button
                    type="button"
                    className="icon-btn"
                    title={t("codeSpace.collapseTip")}
                    onClick={() => setRailed(true)}
                  >
                    <PanelLeftClose />
                  </button>
                </div>
              </div>
              <div className="cs-pane" data-tab="files" hidden={sideTab !== "files"}>
                <div className="cs-find">
                  <Search />
                  <input
                    ref={findEl}
                    value={query}
                    spellCheck={false}
                    placeholder={t("codeSpace.find.placeholder")}
                    aria-label={t("codeSpace.find.aria")}
                    onChange={(e) => {
                      setQuery(e.target.value);
                      setFoundAt(0);
                      setIndexed(true);
                    }}
                    onFocus={() => setIndexed(true)}
                    onKeyDown={findKeys}
                  />
                  {query && (
                    <button
                      type="button"
                      className="icon-btn"
                      title={t("codeSpace.find.clearTip")}
                      onClick={() => {
                        setQuery("");
                        findEl.current?.focus();
                      }}
                    >
                      <X />
                    </button>
                  )}
                </div>
                {query.trim() ? (
                  <FoundFiles
                    query={query.trim()}
                    hits={hits}
                    walking={index.walking}
                    at={foundAt}
                    onAt={setFoundAt}
                    onOpen={pickFound}
                  />
                ) : !extras.length ? (
                  mainTree
                ) : null}
                {extras.length > 0 && (
                  <div className="cs-roots" hidden={!!query.trim()}>
                    <section
                      className={`cs-root${mainOpen ? " open" : ""}`}
                      aria-label={t("codeSpace.root.aria", { name: folderName(folder) })}
                    >
                      <button
                        type="button"
                        className="cs-root-head"
                        aria-expanded={mainOpen}
                        title={`${folder}\n${t("codeSpace.root.mainTip")}`}
                        onClick={() => setMainOpen((o) => !o)}
                      >
                        <ChevronRight className={`cs-chev${mainOpen ? " open" : ""}`} />
                        <span>{folderName(folder)}</span>
                        {changes > 0 && <b title={t("codeSpace.changedFiles", { count: changes })}>{changes}</b>}
                      </button>
                      {mainOpen && mainTree}
                    </section>
                    {extras.map((x) => (
                      <ExtraFolder
                        key={x.path}
                        at={x}
                        active={activeTab?.at || activeTab?.web ? null : active}
                        live={live}
                        locked={isHidden}
                        indexed={indexed}
                        onFiles={gotFiles}
                        onGit={gotGit}
                        onDisk={extraDisk}
                        onAll={extraAll}
                        onError={say}
                        onRenamed={renamed}
                        onDeleted={deleted}
                        onChange={openChange}
                        onCommitFile={openCommitFile}
                        onOpen={(path, o) => {
                          took();
                          openFile(path, { pin: o.pin, diff: o.diff, focus: o.pin });
                        }}
                      />
                    ))}
                  </div>
                )}
              </div>
              <div className="cs-pane cs-pane-git" data-tab="git" hidden={sideTab !== "git"}>
                <GitPanels
                  pane
                  say={say}
                  unsaved={Object.keys(docs).filter((p) => docs[p]?.dirty)}
                  root={folder}
                  git={git}
                  gitN={gitN}
                  file={activeTab?.web ? activeTab.web.path : activeTab?.at ? activeTab.at.file : active}
                  onChange={openChange}
                  onCommitFile={openCommitFile}
                  onOpen={(p) => {
                    took();
                    openFile(p, { pin: true, focus: true });
                  }}
                  onOpenAt={(p, line) => openAt(p, line ? { line } : undefined)}
                />
              </div>
              {SIDE_TABS.filter((t) => t.Panel && sideSeen.includes(t.id)).map((t) => (
                <div className="cs-pane" data-tab={t.id} key={t.id} hidden={sideTab !== t.id}>
                  {t.Panel!({
                    root: folder,
                    roots: sideRoots,
                    active: activeTab?.at || activeTab?.web ? null : active,
                    open: openAt,
                    editors,
                    wake: () => void getEditors(),
                    say,
                    changeN: siteN,
                    shown: sideTab === t.id && !railed,
                    hidden: isHidden,
                    badge: (n) => setBadges((b) => ((b[t.id] || 0) === (n || 0) ? b : { ...b, [t.id]: n || 0 })),
                  })}
                </div>
              ))}
              {office && sideSeen.includes("office") && (
                <div className="cs-pane" data-tab="office" hidden={sideTab !== "office"}>
                  {office.view(sideTab === "office" && !railed)}
                </div>
              )}
              <div className="cs-side-foot">
                {git?.repo ? (
                  <span
                    className="cs-branch"
                    title={
                      changes
                        ? t("codeSpace.branch.changedTip", { branch: git.branch, count: changes })
                        : t("codeSpace.branch.cleanTip", { branch: git.branch })
                    }
                  >
                    <GitBranch />
                    <span>{git.branch || t("codeSpace.branch.none")}</span>
                    {changes > 0 && <b>{changes}</b>}
                  </span>
                ) : (
                  <span className="cs-branch" />
                )}
                {link === "off" && (
                  <span className="cs-offline" title={t("codeSpace.offline.tip")}>
                    <TriangleAlert /> {t("codeSpace.offline.label")}
                  </span>
                )}
              </div>
            </>
          )}
        </nav>
      )}
      {!railed && folder && !narrow && (
        <div
          className="cs-split"
          role="separator"
          aria-orientation="vertical"
          title={t("codeSpace.resizeTip")}
          onPointerDown={drag("side")}
          onDoubleClick={() => resetW("side")}
        />
      )}
      {narrow && peek && <div className="cs-shade" onClick={() => setPeek(false)} />}

      {editing && (
        <div className="cs-edit">
          <EditorGroups ctx={ctx} />
          <div className="cs-status">
            <span className="cs-status-path" title={shownPath}>
              {shownPath.split("/").map((part, i, all) => (
                <span key={i}>
                  {part}
                  {i < all.length - 1 && <i>/</i>}
                </span>
              ))}
              {activeTab?.at && <span className="cs-status-at"> @ {activeTab.at.short}</span>}
            </span>
            {doc?.state === "image" && (
              <>
                {doc.dims && (
                  <span title={t("codeSpace.status.sizeTip")}>
                    {doc.dims.w} × {doc.dims.h}
                  </span>
                )}
                <span>{fmtSize(doc.size)}</span>
              </>
            )}
            {doc?.state === "web" && <span>{t("codeSpace.status.preview")}</span>}
            {doc?.state === "ready" && (
              <>
                <CursorPos store={cursorAt} path={active} />
                {lspInfo && (
                  <LspStatus
                    info={lspInfo}
                    onInstall={() => editors?.lspInstall(active!)}
                    onRestart={() => editors?.lspRestart(active!)}
                  />
                )}
                {!doc.readOnly && <AiStatus kept={!!active && !!isHidden?.(where(active).rel)} say={say} />}
                {!doc.readOnly && active && (
                  <FormatStatus path={active} at={where(active)} editors={editors} lsp={lspInfo} say={say} />
                )}
                <span>{doc.lang || t("codeSpace.status.plainText")}</span>
                {doc.readOnly ? (
                  <span title={t("codeSpace.status.readOnlyTip")}>{t("codeSpace.status.readOnly")}</span>
                ) : (
                  <span
                    className={`cs-saved${doc.dirty ? " dirty" : ""}`}
                    title={
                      [doc.dirty ? withKey(t("codeSpace.status.unsavedTip"), "code.save") : "", formattedBy(active!)]
                        .filter(Boolean)
                        .join("\n") || undefined
                    }
                  >
                    {doc.saving
                      ? t("codeSpace.status.saving")
                      : doc.dirty
                        ? t("codeSpace.status.unsaved")
                        : t("codeSpace.status.saved")}
                  </span>
                )}
              </>
            )}
            <button
              type="button"
              className={`cs-status-follow${follow ? (paused ? " paused" : " on") : ""}`}
              onClick={toggleFollow}
              title={
                !follow
                  ? t("codeSpace.follow.startTip")
                  : paused
                    ? t("codeSpace.follow.resumeTip")
                    : t("codeSpace.follow.stopTip")
              }
            >
              {!follow ? <LocateOff /> : paused ? <Locate /> : <LocateFixed />}
              {!follow ? t("codeSpace.follow.off") : paused ? t("codeSpace.follow.paused") : t("codeSpace.follow.on")}
            </button>
          </div>
        </div>
      )}
      {editing && (
        <div
          className="cs-split"
          role="separator"
          aria-orientation="vertical"
          title={t("codeSpace.resizeTip")}
          onPointerDown={drag("chat")}
          onDoubleClick={() => resetW("chat")}
        />
      )}
      <div className="cs-chat">{children}</div>
      {note && (
        <div className="cs-toast">
          <div className={`toast${note.ok ? "" : " warn"}`}>
            {note.ok ? <Check /> : <TriangleAlert />}
            <span>{note.text}</span>
            <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={() => setNote(null)}>
              <X />
            </button>
          </div>
        </div>
      )}
      {picking && (
        <FolderPicker start={folder} recent={info?.recent || []} onPick={onFolder} onClose={() => setPicking(false)} />
      )}
    </div>
  );
}

/** What the file's language server is doing, in the status bar: the problems in the file (a click lists them), or
 *  that it's being installed or started, or a button to install it, or why it stopped (a click starts it again). */
function LspStatus({ info, onInstall, onRestart }: { info: LspInfo; onInstall: () => void; onRestart: () => void }) {
  const { t } = useTranslation("code");
  const keys = keysOf("side.problems")[0];
  if (info.state === "missing")
    return (
      <button
        type="button"
        className="cs-status-btn"
        title={[t("codeSpace.lsp.installTip", { name: info.name }), info.message].filter(Boolean).join("\n")}
        onClick={onInstall}
      >
        <Download />
        {t("codeSpace.lsp.install", { name: info.name })}
      </button>
    );
  if (info.state === "installing")
    return (
      <span className="cs-status-lsp">
        <LoaderCircle className="spin" />
        {t("codeSpace.lsp.installing", { name: info.name })}
      </span>
    );
  if (info.state === "starting")
    return (
      <span className="cs-status-lsp">
        <LoaderCircle className="spin" />
        {t("codeSpace.lsp.starting", { name: info.name })}
      </span>
    );
  if (info.state === "failed" || info.state === "off")
    return (
      <button
        type="button"
        className="cs-status-btn warn"
        title={[info.message, t("codeSpace.lsp.restartTip", { name: info.name })].filter(Boolean).join("\n")}
        onClick={onRestart}
      >
        <TriangleAlert />
        {t("codeSpace.lsp.stopped", { name: info.name })}
        <RotateCw />
      </button>
    );
  const n = info.errors + info.warnings;
  return (
    <>
      {info.progress && (
        <span className="cs-status-lsp" title={info.progress}>
          <LoaderCircle className="spin" />
          {info.progress}
        </span>
      )}
      <button
        type="button"
        className={`cs-status-btn${info.errors ? " warn" : ""}`}
        title={
          keys
            ? t("codeSpace.withKey", { tip: t("codeSpace.lsp.problemsTip"), key: label(keys) })
            : t("codeSpace.lsp.problemsTip")
        }
        onClick={() => run("side.problems")}
      >
        {n ? <TriangleAlert /> : <Check />}
        {n
          ? formatList(
              [
                info.errors ? t("codeSpace.lsp.errors", { count: info.errors }) : "",
                info.warnings ? t("codeSpace.lsp.warnings", { count: info.warnings }) : "",
              ].filter(Boolean),
            )
          : t("codeSpace.lsp.noProblems")}
      </button>
    </>
  );
}
