// A project's page. Its head says where you are: the project's name (a click goes to its Overview), and the chat
// that's open (a click lists the project's chats, open or not, to go to one: ChatMenu.tsx). Under it, the folder and
// files at the left (CodeSpace) and the project's chats at the right, tiled like the files (ChatTiles.tsx): one tile
// or several, each with its own tabs. The first tab is the project's home, the Overview (Overview.tsx): where you left
// off, what needs you, a message box that starts a new chat, and all the chats. Follow mode and the files follow the
// chat in the tile that has the focus. A chat that works in a separate copy of the project says so in one line above
// it, with the way to look at what it changed and to bring that into the project.
// The page is left as it was found: the tiles, their tabs, the one in front and the tile that had the focus, when each
// chat was last in sight and the files opened last are kept with the project (keep.ts), so opening it again (after a
// reload, a restart, from another address) lands exactly there.
import { askConfirm } from "../Ask";
import type { SettingsAt } from "../Settings";
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import i18n from "i18next";
import { Trans, useTranslation } from "react-i18next";
import {
  ChevronDown,
  ChevronRight,
  Columns2,
  Ellipsis,
  Files,
  FlaskConical,
  Folder,
  FolderPlus,
  House,
  LoaderCircle,
  Lock,
  Pencil,
  Rows2,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import type { CodeAllow } from "../../shared/code";
import { DEFAULT_HIDE, type Project, type ProjectLayout, type ProjectSummary } from "../../shared/projects";
import type { CodeInfo } from "../../shared/code";
import { FolderPicker } from "../code/FolderPicker";
import type { Theme } from "../../shared/theme";
import type { AppInfo, ModelList } from "../../shared/types";
import { api, post } from "../api";
import { ChatView } from "../ChatView";
import { CodeSpace, type CodeSpaceProps } from "../code/CodeSpace";
import { baseName, callFolder, folderName } from "../code/files";
import {
  activate,
  activeOf,
  addTab,
  canSplit,
  evenOut,
  focusedOf,
  fromKept,
  groupOf,
  groupsOf,
  keptOf,
  mapGroups,
  moveTab,
  pane,
  removeTab,
  resize,
  tabsOf,
  type Space,
} from "../code/space";
import { ChatTiles, type TilesCtx } from "./ChatTiles";
import { Office } from "./Office";
import { RenameField } from "./Rename";
import { helpersOf, RunMark, shortAgo } from "./parts";
import { ChatMenu, type ChatEntry, type ChatGroup } from "./ChatMenu";
import { keysOf, label, pick as pickOne, useCommands, type PickItem } from "../commands";
import { Projects } from "./runs";
import { loopRun, useLoops } from "../loop/loop";
import { LoopPanel } from "../loop/LoopPanel";
import { codeOf, flushLayout, knownLayout, loadLayout, restoreCode, saveLayout } from "./keep";
import { setProjectFront } from "../appViews";
import { agoWords, deleteChat, Overview, OverviewHead } from "./Overview";
import { runTests, TestsButton, TestsDialog } from "./tests";
import type { ProjectTests } from "../../shared/tests";
import "./project.css";

type PChat = ProjectSummary["chats"][number];
type Activity = CodeSpaceProps["activity"];
type Opened = NonNullable<CodeSpaceProps["open"]>;
/** The tab that is the project's home. */
const HOME = "overview";

interface Props {
  hidden: boolean;
  project: ProjectSummary;
  theme: Theme;
  models: ModelList;
  model: string;
  apps: AppInfo[];
  /** A chat to open (a click on a message from it, a step that names it), or a file (a chat's go_to); a new `n` each time. */
  show?: { chat?: string; file?: string; n: number } | null;
  onOpenApp: (id: string, target?: unknown) => void;
  onOpenSettings: (at?: SettingsAt) => void;
  onAppChanged: (id: string) => void;
  /** A chat was deleted: the sidebar's list of chats is fetched again. */
  onChatsChanged?: () => void;
}

const kept = <T,>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
};

/** Closes something that floats on a click anywhere else, or Escape. */
function useAway(open: boolean, close: () => void) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!el.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return el;
}

/** The page, once it's known how it was left (at once when this page knew it already). */
export function ProjectView(props: Props) {
  const { t } = useTranslation("projects");
  const { project } = props;
  const [layout, setLayout] = useState<ProjectLayout | null>(() => knownLayout(project.id));
  useEffect(() => {
    if (layout) return;
    let over = false;
    // (The code view's open files and widths come back first, where the browser doesn't have them: it reads them as it starts.)
    loadLayout(project.id).then((l) => {
      if (over) return;
      restoreCode(project.folder, l);
      setLayout(l);
    });
    return () => {
      over = true;
    };
  }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!layout)
    return (
      <div className="pj" hidden={props.hidden}>
        <div className="empty frame-wait">
          <LoaderCircle className="spin" /> {t("page.opening")}
        </div>
      </div>
    );
  return <ProjectPage {...props} layout={layout} />;
}

function ProjectPage({
  hidden,
  project,
  theme,
  models,
  model,
  apps,
  show,
  onOpenApp,
  onOpenSettings,
  onAppChanged,
  onChatsChanged,
  layout,
}: Props & { layout: ProjectLayout }) {
  const { t, i18n: lang } = useTranslation("projects");
  const { runs: said, refresh } = useContext(Projects);
  // (What a chat is doing, its loop counted in: one that keeps going is at work between its turns too.)
  const loops = useLoops();
  const runs = useMemo(() => {
    const all = { ...said };
    for (const [id, l] of Object.entries(loops)) {
      const r = loopRun(id, said[id], l);
      if (r) all[id] = r;
    }
    return all;
  }, [said, loops, lang.language]); // eslint-disable-line react-hooks/exhaustive-deps
  const chats = project.chats,
    byId = useMemo(() => new Map(chats.map((c) => [c.id, c])), [chats]);
  const family = useMemo(() => helpersOf(project), [project]);
  // A tab's key is its chat's id; a new chat's tab has a key of its own ("new-3") until it's made with its first
  // message, and keeps that key for as long as this page is open (`made` says which chat it became).
  const [made, setMade] = useState<Record<string, string>>({});
  const chatOf = (key: string) => made[key] || (byId.has(key) ? key : "");
  const keyOf = useCallback((chat: string) => Object.keys(made).find((k) => made[k] === chat) || chat, [made]);
  const drafts = useRef(0);
  /** The new chat that the Overview's message box starts (there is always one waiting). */
  const [homeDraft, setHomeDraft] = useState(() => `new-${++drafts.current}`);
  // The tiles as they were left, with the focus on the tile whose tab was in front (a chat deleted meanwhile is left
  // out; its tile's next tab is in front then, and with the tile gone, the first tile has the focus).
  const [space, setSpace] = useState<Space>(() => {
    const was = fromKept(layout.tiles, 30);
    let s = mapGroups(was, (g) => ({ ...g, tabs: g.tabs.filter((t) => t.path === HOME || byId.has(t.path)) }));
    if (!s.root) {
      const first = pane([{ path: HOME }]);
      return { root: first, focus: first.id };
    }
    if (!tabsOf(s).some((t) => t.path === HOME)) {
      const first = groupsOf(s)[0];
      s = mapGroups(s, (g) => (g.id === first.id ? { ...g, tabs: [{ path: HOME }, ...g.tabs] } : g));
    }
    const front = layout.front ? groupOf(s, layout.front) : undefined;
    return { ...s, focus: front?.id || groupsOf(s)[0].id };
  });
  // The layout is kept, by chat (a new chat that isn't made yet isn't), with the tab in front of the focused tile.
  useEffect(() => {
    const named = mapGroups(space, (g) => {
      const tabs = g.tabs.flatMap((t) => (t.path === HOME ? [t] : chatOf(t.path) ? [{ path: chatOf(t.path) }] : []));
      return { ...g, tabs, active: g.active === HOME ? HOME : chatOf(g.active || "") || tabs[0]?.path || null };
    });
    const focused = groupsOf(named).find((g) => g.id === space.focus);
    saveLayout(project.id, { tiles: keptOf(named.root), front: focused?.active || HOME });
  }, [space, made]); // eslint-disable-line react-hooks/exhaustive-deps
  // (A tab whose chat is gone, deleted elsewhere, goes with it.)
  const gone = tabsOf(space)
    .filter((t) => t.path !== HOME && !t.path.startsWith("new-") && !byId.has(t.path))
    .map((t) => t.path)
    .join("|");
  useEffect(() => {
    if (gone)
      setSpace((s) => {
        const dead = new Set(gone.split("|"));
        return mapGroups(s, (g) => ({
          ...g,
          tabs: g.tabs.filter((t) => !dead.has(t.path)),
          active: dead.has(g.active || "") ? null : g.active,
        }));
      });
  }, [gone]);
  // (A pane must have a chosen tab.)
  useEffect(() => {
    if (groupsOf(space).some((g) => !g.active || !g.tabs.some((t) => t.path === g.active)))
      setSpace((s) =>
        mapGroups(s, (g) => (g.tabs.some((t) => t.path === g.active) ? g : { ...g, active: g.tabs[0]?.path ?? null })),
      );
  }, [space]);

  const openChat = useCallback(
    (chat: string) =>
      setSpace((s) => {
        const key = keyOf(chat);
        return groupOf(s, key) ? activate(s, key) : addTab(s, { path: key });
      }),
    [keyOf],
  );
  /** A chat in a tile of its own, at the right of the one it's in (or of the focused one). */
  const openBeside = (chat: string) =>
    setSpace((s) => {
      const key = keyOf(chat);
      let t = groupOf(s, key) ? s : addTab(s, { path: key });
      const g = groupOf(t, key),
        was = groupOf(s, key)?.active ?? focusedOf(s)?.active;
      if (g && canSplit(t, key, g.id)) t = moveTab(t, key, { edge: "right", of: g.id });
      // (The tile it came from shows what it showed before: the Overview, when it was opened from there.)
      if (g && was && was !== key)
        t = mapGroups(t, (x) => (x.id === g.id && x.tabs.some((tab) => tab.path === was) ? { ...x, active: was } : x));
      return activate(t, key);
    });
  // (A chat handed over as the page is made is opened too: App clears it when a project opens without one.)
  const shown = useRef(0);
  useEffect(() => {
    if (show && show.n !== shown.current) {
      shown.current = show.n;
      if (show.chat) openChat(show.chat);
      if (show.file) setOpened({ file: show.file, n: ++opens.current });
    }
  }, [show, openChat]);
  const goHome = () => setSpace((s) => activate(s, HOME));
  const add = (group?: string) => setSpace((s) => addTab(s, { path: `new-${++drafts.current}` }, { group }));
  /** The chat whose tab was just closed: the toast offers to delete it, with its data, for a few seconds. */
  const [closed, setClosed] = useState<{
    id: string;
    title: string;
    copy: boolean;
    error?: string;
    deleting?: boolean;
  } | null>(null);
  const closedTimer = useRef(0);
  const close = (key: string) => {
    setSpace((s) => removeTab(s, key));
    const c = byId.get(chatOf(key));
    // (Not one that's still at work: stopping it comes first.)
    if (!c || working(c.id)) return;
    window.clearTimeout(closedTimer.current);
    setClosed({ id: c.id, title: c.title || t("page.newChat"), copy: c.place.kind === "worktree" && !c.place.ended });
    closedTimer.current = window.setTimeout(() => setClosed(null), 10_000);
  };
  const deleteClosed = async () => {
    if (!closed) return;
    window.clearTimeout(closedTimer.current);
    setClosed({ ...closed, deleting: true });
    try {
      await api(`/api/chats/${closed.id}`, { method: "DELETE" });
      setClosed(null);
      refresh();
      onChatsChanged?.();
    } catch (e) {
      setClosed({ ...closed, error: (e as Error).message });
      closedTimer.current = window.setTimeout(() => setClosed(null), 9000);
    }
  };

  // What a new chat of the project starts with (its model and mode), when the project says.
  // (And its other folders, and which files are kept from the model.)
  const [detail, setDetail] = useState<Project | null>(null);
  useEffect(() => {
    api<Project>(`/api/projects/${project.id}`)
      .then(setDetail)
      .catch(() => {});
  }, [project.id]);
  const defaults = detail?.defaults || null,
    folders = detail?.folders || project.folders || [],
    hide = detail ? (detail.hide ?? DEFAULT_HIDE) : DEFAULT_HIDE;
  const [note, setNote] = useState("");
  /** Changes the project (its other folders, what's kept from the model). */
  const change = async (what: {
    folders?: Project["folders"];
    hide?: string[] | null;
    tests?: ProjectTests | null;
    office?: Project["office"];
  }) => {
    setNote("");
    try {
      setDetail(await api<Project>(`/api/projects/${project.id}`, { method: "PATCH", body: JSON.stringify(what) }));
      refresh();
      return true;
    } catch (e) {
      setNote((e as Error).message);
      window.setTimeout(() => setNote(""), 9000);
      return false;
    }
  };
  const [picking, setPicking] = useState<string[] | null>(null);
  const addFolder = () => {
    api<CodeInfo>("/api/code").then(
      (i) => setPicking(i.recent || []),
      () => setPicking([]),
    );
  };
  const dropFolder = (path: string) => change({ folders: folders.filter((f) => f.path !== path) });
  const [keeping, setKeeping] = useState(false);
  // The project's tests (tests.tsx): their settings' dialog, and the head's pop-up opened by the palette's command.
  const tests = detail?.tests?.command ? detail.tests : null;
  const [testing, setTesting] = useState(false),
    [showTests, setShowTests] = useState(0);
  // (The page's element, pjEl below: the command is there while this project's page is shown.)
  const testsEl = useMemo(
    () => ({
      get current() {
        return pjEl.current;
      },
    }),
    [],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  useCommands(
    testsEl,
    tests
      ? {
          "project.tests": () => {
            runTests(project.id).catch(() => {});
            setShowTests((n) => n + 1);
          },
        }
      : {},
  );
  const [menu, setMenu] = useState(false),
    menuEl = useAway(menu, () => setMenu(false));
  // Each chat has its own model: the one it was started with, until another is picked for it here.
  const [picked, setPicked] = useState<Record<string, string>>(
    () => kept<Record<string, string>>(`portal-pj-models:${project.id}`) || {},
  );
  const able = (m?: string) => !!m && models.models.some((x) => x.id === m);
  const modelOf = (key: string) =>
    [picked[chatOf(key) || key], chatOf(key) ? byId.get(chatOf(key))?.model : defaults?.model, model].find(able) ||
    model;
  const pick = (key: string, m: string) =>
    setPicked((p) => {
      const next = { ...p, [chatOf(key) || key]: m };
      localStorage.setItem(`portal-pj-models:${project.id}`, JSON.stringify(next));
      return next;
    });

  // What each chat does to a file, and which file it wants shown: the folder's place gets the focused tile's chat's.
  const [acts, setActs] = useState<Record<string, Activity>>({});
  const [opened, setOpened] = useState<Opened | null>(null);
  const opens = useRef(0);
  const tell = useMemo(() => new Map<string, { onActivity: (a: Activity) => void; onOpen: (o: Opened) => void }>(), []);
  const told = (key: string) => {
    if (!tell.has(key))
      tell.set(key, {
        onActivity: (a) => setActs((now) => (now[key] === a ? now : { ...now, [key]: a })),
        onOpen: (o) => setOpened({ ...o, n: ++opens.current }),
      });
    return tell.get(key)!;
  };
  const working = (id?: string) => {
    const s = id ? runs[id]?.state : undefined;
    return s === "working" || s === "waiting";
  };
  const apartOf = (c?: PChat) => !!c && c.place.kind === "worktree" && !c.place.ended;
  // (The files' side shows a separate copy under the project's name, not under its folder's.)
  for (const c of project.chats)
    if (apartOf(c)) callFolder(c.place.path, t("page.copyFolder", { name: baseName(project.folder) }));
  const at = activeOf(space) || HOME,
    atKey = at === HOME ? homeDraft : at,
    here = byId.get(chatOf(atKey));
  const folder = apartOf(here) ? here!.place.path : project.folder;
  const othersBusy = chats.some((c) => runs[c.id]?.state === "working");

  /** A new chat is made, with its first message: in the folder, or in a separate copy. The Overview's becomes a tab
   *  of its own, and the Overview gets a new one to start. */
  const create = (key: string) => async (place: "folder" | "worktree", m: string, allow?: CodeAllow) => {
    const r = await post<{ chatId: string }>(`/api/projects/${project.id}/chats`, {
      model: m,
      place,
      ...(allow ? { allow } : {}),
    });
    setMade((now) => ({ ...now, [key]: r.chatId }));
    if (key === homeDraftNow.current) {
      setHomeDraft(`new-${++drafts.current}`);
      setSpace((s) => addTab(s, { path: key }, { group: groupOf(s, HOME)?.id }));
    }
    refresh();
    return r.chatId;
  };
  /** A new chat was made by the server itself (Keep going): the tab that asked for it becomes that chat's. */
  const started = (key: string) => (chatId: string) => {
    setMade((now) => ({ ...now, [key]: chatId }));
    if (key === homeDraftNow.current) {
      setHomeDraft(`new-${++drafts.current}`);
      setSpace((s) => addTab(s, { path: key }, { group: groupOf(s, HOME)?.id }));
    }
    refresh();
  };
  const homeDraftNow = useRef(homeDraft);
  homeDraftNow.current = homeDraft;

  // What a tab shows lives in an element of its own, which its tile takes in: so a chat moved to another tile, or
  // made from the Overview, is the same one, with what was typed and what it's writing.
  const hosts = useMemo(() => new Map<string, HTMLDivElement>(), []);
  const host = (key: string) => {
    const k = key === HOME ? homeDraft : key;
    if (!hosts.has(k)) {
      const el = document.createElement("div");
      el.className = "pj-host";
      hosts.set(k, el);
    }
    return hosts.get(k)!;
  };
  const keys = [
    homeDraft,
    ...tabsOf(space)
      .map((t) => t.path)
      .filter((k) => k !== HOME),
  ];
  useEffect(() => {
    for (const k of [...hosts.keys()])
      if (!keys.includes(k)) {
        hosts.get(k)!.remove();
        hosts.delete(k);
        tell.delete(k);
      }
  }, [keys.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const inSight = (key: string) => groupsOf(space).some((g) => g.active === (key === homeDraft ? HOME : key));

  // When each chat was last in sight (the Overview's "Pick up where you left off"): stamped as it comes into sight and
  // as it goes (another tab, another page, the page hidden or gone). Leaving the page is stamped too: what happened
  // since is counted from it.
  const [seenAt, setSeenAt] = useState<Record<string, number>>(() => layout.opened || {});
  const [leftAt, setLeftAt] = useState(layout.left);
  const sight = hidden
    ? []
    : [
        ...new Set(
          groupsOf(space)
            .map((g) => (g.active && g.active !== HOME ? chatOf(g.active) : ""))
            .filter(Boolean),
        ),
      ].sort();
  const sightKey = sight.join("|"),
    sightNow = useRef<string[]>([]),
    lastLeft = useRef(layout.left),
    hiddenNow = useRef(hidden);
  hiddenNow.current = hidden;
  useEffect(() => {
    const now = Date.now(),
      stamp = [...new Set([...sightNow.current, ...sight])];
    sightNow.current = sight;
    if (!stamp.length) return;
    const add = Object.fromEntries(stamp.map((id) => [id, now]));
    setSeenAt((s) => ({ ...s, ...add }));
    saveLayout(project.id, { opened: add });
  }, [sightKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!hidden) {
      setLeftAt(lastLeft.current);
      return;
    }
    lastLeft.current = Date.now();
    saveLayout(project.id, { left: lastLeft.current });
    flushLayout(project.id);
  }, [hidden, project.id]);

  // The files opened last in the project's folder, read from what the code view keeps (its open files, each pane's one
  // in front): a file that's opened or brought to the front goes first. That, and the code view's widths, go with
  // the layout.
  const [recentFiles, setRecentFiles] = useState(() => layout.files || []);
  const filesNow = useRef(recentFiles),
    lookFiles = useRef<() => void>(() => {});
  useEffect(() => {
    let was = "",
      first = true;
    const look = () => {
      const code = codeOf(project.folder),
        text = JSON.stringify(code);
      frontFile.current = filesIn(code.panes, true)[0] || "";
      tellFront.current();
      if (text === was) return;
      const before = was ? (JSON.parse(was) as ReturnType<typeof codeOf>).panes : undefined;
      was = text;
      const open = filesIn(code.panes),
        front = filesIn(code.panes, true),
        had = new Set(filesIn(before)),
        hadFront = new Set(filesIn(before, true));
      const list = filesNow.current,
        now = Date.now(),
        known = new Set(list.map((f) => f.path));
      // (The first look only adds what's open and not listed yet: opening the page isn't opening its files.)
      const fresh = first
        ? open.filter((p) => !known.has(p))
        : [...new Set([...front.filter((p) => !hadFront.has(p)), ...open.filter((p) => !had.has(p))])];
      first = false;
      if (!fresh.length) {
        saveLayout(project.id, { code });
        return;
      }
      const next = [...fresh.map((path) => ({ path, at: now })), ...list.filter((f) => !fresh.includes(f.path))].slice(
        0,
        20,
      );
      filesNow.current = next;
      setRecentFiles(next);
      saveLayout(project.id, { code, files: next });
    };
    lookFiles.current = look;
    look();
    const t = window.setInterval(() => {
      if (!document.hidden) look();
    }, 2500);
    return () => window.clearInterval(t);
  }, [project.id, project.folder]);
  // As the page goes away (a reload, the window closed) or this project's page does (another project opened): what's
  // in sight is stamped, and everything is sent.
  useEffect(() => {
    const away = () => {
      lookFiles.current();
      const now = Date.now();
      saveLayout(project.id, {
        ...(hiddenNow.current ? {} : { left: now }),
        ...(sightNow.current.length ? { opened: Object.fromEntries(sightNow.current.map((id) => [id, now])) } : {}),
      });
      flushLayout(project.id, true);
    };
    window.addEventListener("pagehide", away);
    return () => {
      window.removeEventListener("pagehide", away);
      away();
    };
  }, [project.id]);
  const titleOf = (key: string) =>
    key === HOME ? t("page.overview") : byId.get(chatOf(key))?.title || t("page.newChat");
  // (What the model is told stays English.)
  const frontTitle = (key: string) => (key === HOME ? "Overview" : byId.get(chatOf(key))?.title || "New chat");
  // What's in front, for what a turn tells the model of where the person is (appViews.ts): the chat in the focused
  // tile (its Overview, or a new chat not sent yet) and the file in front in the code view.
  const frontFile = useRef(""),
    tellFront = useRef(() => {});
  tellFront.current = () => {
    if (hidden) return;
    const id = at === HOME ? "" : chatOf(atKey),
      file = frontFile.current;
    setProjectFront({
      id: project.id,
      chat: { id, title: frontTitle(at) },
      ...(file
        ? { file: file.startsWith(project.folder) ? file.slice(project.folder.length).replace(/^[\\/]+/, "") : file }
        : {}),
    });
  };
  useEffect(() => tellFront.current(), [hidden, at, atKey, frontTitle(at)]); // eslint-disable-line react-hooks/exhaustive-deps
  /** A chat's new title (a double click on its tab or in the head). The list and the tabs follow once it's saved. */
  const renameOf = (key: string) => {
    const id = key === HOME ? "" : chatOf(key);
    return id
      ? (title: string) => {
          api(`/api/chats/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }).then(refresh, () => {});
        }
      : undefined;
  };
  const [naming, setNaming] = useState(false);

  // ---- Going to a chat: the head's switcher, a tile's list of its tabs, and the command (Alt+C) ----
  const activeAt = (c: PChat) =>
    Math.max(c.updatedAt, runs[c.id]?.state && runs[c.id].state !== "idle" ? runs[c.id].since : 0);
  /** Where a chat stands, for those lists: `rank` 0 when it wants the person, 1 while it works, else 2; and in a word. */
  const standOf = (c?: PChat) => {
    const r = c ? runs[c.id] : undefined,
      s = r?.state || "idle";
    if (!c) return { rank: 2, kind: "", word: "" };
    if (s === "waiting") return { rank: 0, kind: "waiting", word: t("standing.waiting") };
    if (s === "error") return { rank: 0, kind: "error", word: t("standing.error") };
    if (s === "working") return { rank: 1, kind: "working", word: t("standing.working") };
    if (c.last?.cut) return { rank: 0, kind: "cut", word: t("standing.cut") };
    const seen = seenAt[c.id] ?? leftAt;
    if (r && seen && r.since > seen && !sight.includes(c.id)) return { rank: 2, kind: "new", word: t("standing.new") };
    return { rank: 2, kind: "", word: "" };
  };
  const entryOf = (key: string): ChatEntry => {
    if (key === HOME)
      return {
        key,
        title: t("page.overview"),
        mark: <House className="pj-switch-home" />,
        hint: "",
        front: key === at,
      };
    const c = byId.get(chatOf(key)),
      st = standOf(c),
      run = c ? runs[c.id] : undefined;
    return {
      key,
      title: titleOf(key),
      mark: <RunMark run={run} unread={st.kind === "new"} />,
      kind: st.kind,
      front: key === at,
      hint: st.word || (c ? shortAgo(activeAt(c)) : t("standing.notStarted")),
      hintTitle: st.word
        ? run?.doing || undefined
        : c
          ? t("standing.activeTip", { when: agoWords(activeAt(c)) })
          : t("standing.notStartedTip"),
    };
  };
  /** The chats open as tabs, in any tile (what waits for the person first, then what works, then the last active), and
   *  the project's other chats, the last active first. */
  const openKeys = tabsOf(space)
    .map((t) => t.path)
    .filter((k) => k !== HOME);
  const rankOf = (key: string) => {
    const c = byId.get(chatOf(key));
    return { rank: standOf(c).rank, at: c ? activeAt(c) : 0 };
  };
  const openSorted = openKeys
    .map((k) => ({ k, ...rankOf(k) }))
    .sort((a, b) => a.rank - b.rank || b.at - a.at)
    .map((x) => x.k);
  const openIds = new Set(openKeys.map(chatOf).filter(Boolean));
  const others = chats.filter((c) => !openIds.has(c.id)).sort((a, b) => activeAt(b) - activeAt(a));
  /** Goes to a chat (open, or opened as the Overview opens one) and puts the keyboard into its message box, as a click on its tab does. */
  const goTo = (key: string) => {
    openChat(key);
    // (A chat opened just now is put into its tile, and drawn once it's read, a moment later: for half a second its box
    // gets the keyboard whenever nothing else has it.)
    const k = key === HOME ? homeDraft : keyOf(key);
    let tries = 0;
    const put = () => {
      const box = hosts.get(k)?.querySelector<HTMLTextAreaElement>(".cp-box textarea"),
        now = document.activeElement;
      if (box?.isConnected && box.offsetParent && box !== now && (!now || now === document.body || tries === 0))
        box.focus();
      if (++tries < 30) requestAnimationFrame(put);
    };
    requestAnimationFrame(put);
  };
  const switchGroups = (): ChatGroup[] => [
    { name: t("head.open"), note: String(openSorted.length), entries: openSorted.map(entryOf) },
    { name: t("head.others"), note: String(others.length), entries: others.map((c) => entryOf(c.id)), cap: 12 },
  ];
  const [switching, setSwitching] = useState<HTMLElement | null>(null);
  const goKey = keysOf("project.goToChat")[0];
  const pjEl = useRef<HTMLDivElement>(null);
  useCommands(pjEl, {
    "project.goToChat": () => {
      const list = [
        ...openSorted.map((k) => {
          const e = entryOf(k);
          return {
            key: k,
            label: e.title,
            description: k === at ? t("goTo.openFront", { hint: e.hint }) : t("goTo.open", { hint: e.hint }),
          };
        }),
        ...others.map((c) => {
          const e = entryOf(c.id);
          return { key: c.id, label: e.title, description: e.hint };
        }),
      ];
      const items: PickItem[] = list.map((x) => ({ label: x.label, description: x.description, plain: true }));
      void pickOne(list.length ? t("goTo.placeholder") : t("goTo.empty"), items).then((got) => {
        const i = got ? items.indexOf(got) : -1;
        if (i >= 0) goTo(list[i].key);
      });
    },
  });

  // The Overview: its head (above the message box) and the rest (under it).
  const homeProps = {
    project,
    runs,
    loops,
    models,
    family,
    opened: seenAt,
    left: leftAt,
    inSight: new Set(sight),
    files: recentFiles,
    shown: !hidden && inSight(homeDraft),
    onOpen: openChat,
    onBeside: openBeside,
    onOpenFile: (file: string) => setOpened({ file, n: ++opens.current }),
    onRename: (chat: string, title: string) => {
      api(`/api/chats/${chat}`, { method: "PATCH", body: JSON.stringify({ title }) }).then(refresh, () => {});
    },
    onDelete: async (chat: string) => {
      await deleteChat(chat);
      refresh();
      onChatsChanged?.();
    },
    onRenameProject: (name: string) => {
      api(`/api/projects/${project.id}`, { method: "PATCH", body: JSON.stringify({ name }) }).then(refresh, () => {});
    },
  };
  const head = (
    <OverviewHead
      {...homeProps}
      folders={folders}
      hide={hide}
      note={note}
      onAddFolder={addFolder}
      onDropFolder={dropFolder}
      onKept={() => setKeeping(true)}
    />
  );
  const home = <Overview {...homeProps} />;

  const ctx: TilesCtx = {
    space,
    host,
    title: titleOf,
    fixed: (key) => key === HOME,
    rename: renameOf,
    mark: (key) => (key === HOME ? <House className="cs-ico" /> : <RunMark run={runs[chatOf(key)]} />),
    entry: entryOf,
    go: goTo,
    activate: (key) => setSpace((s) => activate(s, key)),
    close,
    add,
    focusGroup: (id) => setSpace((s) => (s.focus === id ? s : { ...s, focus: id })),
    move: (key, to) => {
      if (key !== HOME) setSpace((s) => moveTab(s, key, to));
    },
    resize: (split, i, where) => setSpace((s) => resize(s, split, i, where)),
    evenOut: (split, i) => setSpace((s) => evenOut(s, split, i)),
  };
  // Its office, a tab of the side bar: who finished unseen is told as the Overview tells it; the tab's count is who
  // needs the person.
  const isNew = (c: PChat) => {
    const r = runs[c.id],
      seen = seenAt[c.id] ?? leftAt;
    return !!r && r.state === "idle" && !!seen && r.since > seen && !sight.includes(c.id);
  };
  const officeModel = [defaults?.model, model].find(able) || model;
  const office = {
    badge: chats.filter((c) => runs[c.id]?.state === "waiting" || runs[c.id]?.state === "error").length,
    view: (shown: boolean) => (
      <Office
        project={project}
        runs={runs}
        office={detail?.office}
        isNew={isNew}
        model={officeModel}
        modelName={models.models.find((m) => m.id === officeModel)?.name || officeModel}
        onSave={(o) => change({ office: o })}
        onOpen={openChat}
        onFire={async (chat) => {
          await deleteChat(chat);
          refresh();
          onChatsChanged?.();
        }}
        shown={shown && !hidden}
      />
    ),
  };
  const group = focusedOf(space),
    canTile = !!group && at !== HOME && canSplit(space, at, group.id);

  return (
    <div className="pj" hidden={hidden} ref={pjEl}>
      <div className="pj-head">
        <button
          type="button"
          className={`pj-head-name${at === HOME ? " on" : ""}`}
          title={t("head.overviewTip", { folder: project.folder })}
          onClick={goHome}
        >
          <House />
          <b>{project.name}</b>
        </button>
        {at !== HOME && (
          <>
            <ChevronRight className="pj-head-sep" />
            {naming && renameOf(at) ? (
              <span className="pj-head-chat">
                <RunMark run={runs[chatOf(at)]} />
                <RenameField
                  title={titleOf(at)}
                  onDone={(n) => {
                    setNaming(false);
                    if (n) renameOf(at)!(n);
                  }}
                />
              </span>
            ) : (
              <button
                type="button"
                className={`pj-head-chat pj-head-switch${switching ? " open" : ""}`}
                aria-haspopup="menu"
                aria-expanded={!!switching}
                title={[
                  titleOf(at),
                  goKey ? t("head.switchKeyTip", { key: label(goKey) }) : t("head.switchTip"),
                  renameOf(at) ? t("head.renameHint") : "",
                ]
                  .filter(Boolean)
                  .join("\n")}
                onClick={(e) => {
                  const b = e.currentTarget;
                  setSwitching((w) => (w ? null : b));
                }}
                onDoubleClick={() => {
                  if (renameOf(at)) {
                    setSwitching(null);
                    setNaming(true);
                  }
                }}
              >
                <RunMark run={runs[chatOf(at)]} />
                <span className="pj-head-title">{titleOf(at)}</span>
                <ChevronDown className="pj-head-down" />
              </button>
            )}
          </>
        )}
        {at === HOME && openKeys.length > 0 && (
          <button
            type="button"
            className={`pj-head-switch quiet${switching ? " open" : ""}`}
            aria-haspopup="menu"
            aria-expanded={!!switching}
            title={goKey ? t("head.switchKeyTip", { key: label(goKey) }) : t("head.switchTip")}
            onClick={(e) => {
              const b = e.currentTarget;
              setSwitching((w) => (w ? null : b));
            }}
          >
            <span className="pj-head-title">{t("head.openChats", { count: openKeys.length })}</span>
            <ChevronDown className="pj-head-down" />
          </button>
        )}
        {switching && (
          <ChatMenu
            anchor={switching}
            label={t("head.menuAria")}
            groups={switchGroups()}
            onPick={(e) => goTo(e.key)}
            onClose={() => setSwitching(null)}
            foot={[
              { icon: <House />, label: t("head.overview"), run: goHome },
              ...(at !== HOME && renameOf(at)
                ? [{ icon: <Pencil />, label: t("head.renameChat"), run: () => setNaming(true) }]
                : []),
            ]}
          />
        )}
        <span className="fill" />
        <button
          type="button"
          className="icon-btn"
          disabled={!canTile}
          title={canTile ? t("head.splitRight") : t("head.splitOffTip")}
          onClick={() => group && setSpace((s) => moveTab(s, at, { edge: "right", of: group.id }))}
        >
          <Columns2 />
        </button>
        <button
          type="button"
          className="icon-btn"
          disabled={!canTile}
          title={canTile ? t("head.splitDown") : t("head.splitOffTip")}
          onClick={() => group && setSpace((s) => moveTab(s, at, { edge: "down", of: group.id }))}
        >
          <Rows2 />
        </button>
        {tests && (
          <TestsButton project={project.id} tests={tests} show={showTests} onSettings={() => setTesting(true)} />
        )}
        <div className="menu-wrap pj-head-more" ref={menuEl}>
          <button
            type="button"
            className={`icon-btn${menu ? " on" : ""}`}
            title={t("head.settingsTip")}
            aria-haspopup="menu"
            aria-expanded={menu}
            onClick={() => setMenu((m) => !m)}
          >
            <Ellipsis />
          </button>
          {menu && (
            <div className="menu down pj-pop right" role="menu">
              <div className="menu-head">
                <span>{t("head.folders")}</span>
              </div>
              <div className="menu-item pj-pop-folder" title={project.folder}>
                <Folder />
                <span className="grow">{folderName(project.folder)}</span>
              </div>
              {folders.map((f) => (
                <div key={f.path} className="menu-item pj-pop-folder" title={f.path}>
                  <Folder />
                  <span className="grow">{f.name || folderName(f.path)}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    title={t("head.removeFolderTip")}
                    onClick={() => dropFolder(f.path)}
                  >
                    <X />
                  </button>
                </div>
              ))}
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  setMenu(false);
                  addFolder();
                }}
              >
                <FolderPlus />
                <span className="grow">{t("head.addFolder")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  setMenu(false);
                  setTesting(true);
                }}
              >
                <FlaskConical />
                <span className="grow">{t("head.tests")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                className="menu-item foot"
                onClick={() => {
                  setMenu(false);
                  setKeeping(true);
                }}
              >
                <Lock />
                <span className="grow">{t("head.private")}</span>
              </button>
            </div>
          )}
        </div>
      </div>
      <div className="steps-space pj-space">
        <CodeSpace
          folder={folder}
          onFolder={() => {}}
          locked
          named={project.name}
          activity={acts[atKey] || null}
          open={opened}
          busy={working(chatOf(atKey))}
          folders={folders}
          hide={hide}
          office={office}
        >
          <ChatTiles ctx={ctx} />
        </CodeSpace>
      </div>
      {keys.map((key) => {
        const c = byId.get(chatOf(key)),
          own = apartOf(c),
          isHome = key === homeDraft,
          draft = !c && !made[key];
        const col: ReactNode = (
          <>
            {c && c.place.kind === "worktree" && (
              <Apart project={project.id} chat={c} busy={working(c.id)} onChanged={refresh} />
            )}
            {c && <LoopPanel chatId={c.id} copy={c.place.kind !== "worktree" ? undefined : c.place.ended || "open"} />}
            <ChatView
              hidden={hidden || !inSight(key)}
              chatId={byId.has(key) && !made[key] ? key : null}
              theme={theme}
              models={models}
              model={modelOf(key)}
              onModel={(m) => pick(key, m)}
              apps={apps}
              run={chatOf(key) ? said[chatOf(key)] : undefined}
              project={{
                id: project.id,
                name: project.name,
                folder: own ? c!.place.path : project.folder,
                ...told(key),
                allow: defaults?.allow,
                ...(draft ? { create: create(key), started: started(key), apart: othersBusy } : {}),
                ...(isHome ? { under: head, below: home } : {}),
              }}
              onChat={() => {}}
              onChanged={refresh}
              onOpenApp={onOpenApp}
              onOpenSettings={onOpenSettings}
              onAppChanged={onAppChanged}
            />
          </>
        );
        return createPortal(col, host(key), key);
      })}
      {closed && (
        <div className="toasts">
          <div className={`toast${closed.error ? " warn" : ""}`}>
            {closed.error ? (
              <>
                <TriangleAlert />
                <span>{t("closed.error", { error: closed.error })}</span>
              </>
            ) : (
              <span>
                {closed.copy
                  ? t("closed.questionCopy", { title: closed.title })
                  : t("closed.question", { title: closed.title })}
              </span>
            )}
            {!closed.error && (
              <button
                type="button"
                className="btn small"
                disabled={closed.deleting}
                title={closed.copy ? t("closed.deleteCopyTip") : t("closed.deleteTip")}
                onClick={deleteClosed}
              >
                {closed.deleting ? <LoaderCircle className="spin" /> : <Trash2 />} {t("common:actions.delete")}
              </button>
            )}
            <button
              type="button"
              className="icon-btn"
              title={t("closed.keepTip")}
              onClick={() => {
                window.clearTimeout(closedTimer.current);
                setClosed(null);
              }}
            >
              <X />
            </button>
          </div>
        </div>
      )}
      {picking && (
        <FolderPicker
          recent={picking}
          onPick={(path) => {
            setPicking(null);
            change({ folders: [...folders, { path }] });
          }}
          onClose={() => setPicking(null)}
        />
      )}
      {testing && (
        <TestsDialog
          tests={detail?.tests}
          error={note}
          onSave={async (t) => {
            if (await change({ tests: t })) setTesting(false);
          }}
          onClose={() => setTesting(false)}
        />
      )}
      {keeping && (
        <Kept
          hide={detail?.hide}
          onSave={async (list) => {
            if (await change({ hide: list })) setKeeping(false);
          }}
          error={note}
          onClose={() => setKeeping(false)}
        />
      )}
    </div>
  );
}

/** The files in the code view's kept panes (code/space.ts's kept tree); `front`: only each pane's one in front. */
function filesIn(k: unknown, front = false): string[] {
  const o = k as { tabs?: unknown; active?: unknown; kids?: unknown } | null;
  if (!o || typeof o !== "object") return [];
  if (Array.isArray(o.tabs))
    return front
      ? typeof o.active === "string"
        ? [o.active]
        : []
      : o.tabs.filter((p): p is string => typeof p === "string");
  return Array.isArray(o.kids) ? o.kids.flatMap((x) => filesIn(x, front)) : [];
}

/** Which files the model can't read or change: the patterns, one to a line, to change; and the way back to the usual
 *  ones (keys, passwords, databases, backups). */
function Kept({
  hide,
  error,
  onSave,
  onClose,
}: {
  hide?: string[];
  error: string;
  onSave: (hide: string[] | null) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation("projects");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const [text, setText] = useState((hide ?? DEFAULT_HIDE).join("\n"));
  const list = text
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean),
    usual = list.join("\n") === DEFAULT_HIDE.join("\n");
  return (
    <dialog
      ref={dialog}
      className="dialog pj-kept"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        className="dialog-in"
        onSubmit={(e) => {
          e.preventDefault();
          onSave(usual ? null : list);
        }}
      >
        <div className="dialog-head">
          <h3>{t("kept.title")}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        <p className="muted pj-kept-say">{t("kept.hint")}</p>
        <label className="field">
          <span>
            <Trans t={t} i18nKey="kept.patterns" components={{ code: <code /> }} />
          </span>
          <textarea
            value={text}
            rows={Math.min(14, Math.max(6, list.length + 1))}
            spellCheck={false}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        {!list.length && (
          <div className="msg-error">
            <TriangleAlert /> <span>{t("kept.emptyWarning")}</span>
          </div>
        )}
        {error && (
          <div className="msg-error">
            <TriangleAlert /> <span>{error}</span>
          </div>
        )}
        <div className="dialog-foot">
          <button type="button" className="btn" disabled={usual} onClick={() => setText(DEFAULT_HIDE.join("\n"))}>
            {t("kept.restore")}
          </button>
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("common:actions.cancel")}
          </button>
          <button type="submit" className="btn primary">
            {t("common:actions.save")}
          </button>
        </div>
      </form>
    </dialog>
  );
}

interface Diff {
  files: { path: string; git: "M" | "A" | "D"; added: number; removed: number }[];
  patch: string;
}

/** Above a chat that works in a separate copy of the project: one line that says so and how much it changed, with
 *  the way to look at that and to bring it into the project. Once it's brought over, the line says so until the
 *  project is opened again. */
function Apart({
  project,
  chat,
  busy,
  onChanged,
}: {
  project: string;
  chat: PChat;
  busy: boolean;
  onChanged: () => void;
}) {
  const { t } = useTranslation("projects");
  const at = `/api/projects/${project}/chats/${chat.id}`,
    ended = chat.place.ended;
  const [diff, setDiff] = useState<Diff | null>(null);
  const [review, setReview] = useState(false);
  const [doing, setDoing] = useState<"" | "merge" | "discard">("");
  const [note, setNote] = useState<{ text: string; files?: string[] } | null>(null);
  const [menu, setMenu] = useState(false),
    menuEl = useAway(menu, () => setMenu(false));
  /** It was brought over (or thrown away) while this view was open: said until the project is opened again. */
  const [just, setJust] = useState("");
  // What it changed, read when it's shown and again whenever it stops working.
  const read = useCallback(() => {
    if (!ended) api<Diff>(`${at}/diff`).then(setDiff, () => setDiff(null));
  }, [at, ended]);
  useEffect(() => {
    read();
  }, [busy, read]);
  const bring = async () => {
    if (doing) return;
    setDoing("merge");
    setNote(null);
    try {
      const res = await fetch(`${at}/merge`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }),
        r = await res.json().catch(() => null);
      if (res.ok) {
        setJust("merged");
        setReview(false);
        onChanged();
      }
      // (The server says why: lines changed on both sides, or edits in the folder that aren't committed.)
      else
        setNote(
          r?.conflicts?.length
            ? { text: r?.error || t("apart.conflict"), files: r.conflicts }
            : { text: r?.error || t("apart.error") },
        );
    } catch (e) {
      setNote({ text: (e as Error).message });
    }
    setDoing("");
  };
  const discard = async () => {
    setMenu(false);
    if (
      doing ||
      !(await askConfirm({
        ask: t("apart.discardConfirm", { title: chat.title }),
        ok: t("common:ask.discard"),
        danger: true,
      }))
    )
      return;
    setDoing("discard");
    setNote(null);
    try {
      await post(`${at}/discard`, {});
      setJust("discarded");
      setReview(false);
      onChanged();
    } catch (e) {
      setNote({ text: (e as Error).message });
    }
    setDoing("");
  };
  if (ended && !just) return null;
  if (ended || just)
    return (
      <div className="pj-apart done">
        <Files />
        <span className="pj-apart-what">{(just || ended) === "merged" ? t("apart.merged") : t("apart.discarded")}</span>
      </div>
    );
  const n = diff?.files.length || 0;
  return (
    <div className={`pj-apart${note ? " warn" : ""}`}>
      <div className="pj-apart-line">
        <Files />
        <span className="pj-apart-what" title={t("apart.workingTip")}>
          {t("apart.working")}
          {diff && <> · {n ? t("apart.changed", { count: n }) : t("apart.nothingYet")}</>}
        </span>
        <button type="button" className="btn small" disabled={!n} onClick={() => setReview(true)}>
          {t("apart.review")}
        </button>
        <button
          type="button"
          className="btn small primary"
          disabled={!n || busy || !!doing}
          title={busy ? t("apart.mergeBusyTip") : t("apart.mergeTip")}
          onClick={bring}
        >
          {doing === "merge" && <LoaderCircle className="spin" />} {t("apart.merge")}
        </button>
        <div className="menu-wrap" ref={menuEl}>
          <button
            type="button"
            className="icon-btn"
            title={t("common:actions.more")}
            aria-haspopup="menu"
            onClick={() => setMenu((m) => !m)}
          >
            <Ellipsis />
          </button>
          {menu && (
            <div className="menu down pj-pop right" role="menu">
              <button type="button" role="menuitem" className="menu-item" disabled={busy} onClick={discard}>
                <Trash2 />
                <span className="grow">{t("apart.discard")}</span>
              </button>
            </div>
          )}
        </div>
      </div>
      {note && (
        <div className="pj-apart-note">
          <TriangleAlert />
          <span>
            {note.text}
            {note.files && (
              <>
                {" "}
                {note.files.map((f) => (
                  <code key={f}>{f}</code>
                ))}
              </>
            )}
          </span>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={() => setNote(null)}>
            <X />
          </button>
        </div>
      )}
      {review && diff && (
        <Changes
          title={chat.title}
          diff={diff}
          busy={busy || !!doing}
          onBring={bring}
          onDiscard={discard}
          onClose={() => setReview(false)}
        />
      )}
    </div>
  );
}

/** A patch (git's unified diff) as its files, each with its lines: kept, added, removed, numbered as in the new file
 *  (removed lines as in the old). */
function filesOf(patch: string) {
  const files: { path: string; rows: { kind: "same" | "add" | "del" | "skip"; text: string; no: string }[] }[] = [];
  let cur: (typeof files)[number] | null = null,
    o = 0,
    n = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("diff --git ")) {
      cur = { path: (/ b\/(.+)$/.exec(line)?.[1] || line.slice(11)).trim(), rows: [] };
      files.push(cur);
      continue;
    }
    if (!cur) continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
    if (hunk) {
      o = +hunk[1];
      n = +hunk[2];
      if (cur.rows.length) cur.rows.push({ kind: "skip", text: hunk[3].trim(), no: "" });
      continue;
    }
    if (/^(---|\+\+\+|index |new file|deleted file|similarity|rename |old mode|new mode|Binary |\\ )/.test(line)) {
      if (line.startsWith("Binary ")) cur.rows.push({ kind: "skip", text: i18n.t("projects:changes.binary"), no: "" });
      continue;
    }
    if (line.startsWith("+")) cur.rows.push({ kind: "add", text: line.slice(1), no: String(n++) });
    else if (line.startsWith("-")) cur.rows.push({ kind: "del", text: line.slice(1), no: String(o++) });
    else if (line.startsWith(" ")) {
      cur.rows.push({ kind: "same", text: line.slice(1), no: String(n++) });
      o++;
    }
  }
  return files;
}

/** What a chat changed in its separate copy: every file as a card, like an edit's in the chat; and what to do with it. */
function Changes({
  title,
  diff,
  busy,
  onBring,
  onDiscard,
  onClose,
}: {
  title: string;
  diff: Diff;
  busy: boolean;
  onBring: () => void;
  onDiscard: () => void;
  onClose: () => void;
}) {
  const { t, i18n: lang } = useTranslation("projects");
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const files = useMemo(() => filesOf(diff.patch || ""), [diff.patch, lang.language]); // eslint-disable-line react-hooks/exhaustive-deps
  const added = diff.files.reduce((n, f) => n + f.added, 0),
    removed = diff.files.reduce((n, f) => n + f.removed, 0);
  return (
    <dialog
      ref={dialog}
      className="dialog wide pj-changes"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog-in">
        <div className="dialog-head">
          <h3>{t("changes.title", { title })}</h3>
          <button type="button" className="icon-btn" title={t("common:actions.close")} onClick={onClose}>
            <X />
          </button>
        </div>
        <div className="pj-changes-sum">
          {t("changes.files", { count: diff.files.length })}{" "}
          <span className="steps-delta">
            <b className="add">+{added}</b>
            <b className="del">−{removed}</b>
          </span>{" "}
          · {t("changes.notMerged")}
        </div>
        <div className="pj-changes-list">
          {diff.files.map((f) => {
            const rows = files.find((x) => x.path === f.path)?.rows || [];
            return (
              <div key={f.path} className="steps-card steps-diff">
                <div className="steps-card-head">
                  <Files />
                  <span className="steps-card-name">{f.path}</span>
                  <span className="pj-git" data-git={f.git}>
                    {f.git === "A" ? t("changes.added") : f.git === "D" ? t("changes.deleted") : t("changes.modified")}
                  </span>
                  <span className="steps-delta">
                    {!!f.added && <b className="add">+{f.added}</b>}
                    {!!f.removed && <b className="del">−{f.removed}</b>}
                  </span>
                </div>
                {rows.length > 0 && (
                  <div className="steps-diff-in">
                    <div className="steps-hunk nums">
                      {rows.slice(0, 600).map((r, i) =>
                        r.kind === "skip" ? (
                          <div key={i} className="steps-dl skip">
                            <span className="steps-no" />
                            <span className="steps-sign" />
                            <span>{r.text}</span>
                          </div>
                        ) : (
                          <div key={i} className={`steps-dl ${r.kind}`}>
                            <span className="steps-no">{r.no}</span>
                            <span className="steps-sign">{r.kind === "add" ? "+" : r.kind === "del" ? "−" : ""}</span>
                            <code>{r.text || " "}</code>
                          </div>
                        ),
                      )}
                      {rows.length > 600 && (
                        <div className="steps-dl skip">
                          <span className="steps-no" />
                          <span className="steps-sign" />
                          <span>{t("changes.moreLines", { count: rows.length - 600 })}</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="dialog-foot">
          <button
            type="button"
            className="btn pj-discard"
            disabled={busy}
            title={t("changes.discardTip")}
            onClick={onDiscard}
          >
            <Trash2 /> {t("changes.discard")}
          </button>
          <span className="fill" />
          <button type="button" className="btn" onClick={onClose}>
            {t("common:actions.close")}
          </button>
          <button type="button" className="btn primary" disabled={busy} title={t("apart.mergeTip")} onClick={onBring}>
            {t("apart.merge")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
