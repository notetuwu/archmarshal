// The frame around everything: the sidebar, and next to it the chat, an embedded app, search, settings or the theme.
// It holds what every view shares: the settings (with the theme), the models, the apps and the list of chats.
import { askConfirm } from "./Ask";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { CodeInfo } from "../shared/code";
import type { ProjectSummary } from "../shared/projects";
import { FolderPicker } from "./code/FolderPicker";
import { ProjectView } from "./projects/ProjectView";
import { Projects, useProjects } from "./projects/runs";
import { ExternalLink, LoaderCircle, Play, RefreshCw, RotateCw, TriangleAlert } from "lucide-react";
import { appThemeCss, themeVars, WALL_POS_CSS, type Theme } from "../shared/theme";
import type { AppInfo, ChatSummary, Focus, GoPlace, ModelList, SettingsView } from "../shared/types";
import { MailView, type MailTarget } from "./MailView";
import { DriveView } from "./drive/DriveView";
import { listenDesk } from "./mailDesk";
import { ActivityIsland, useActivity } from "./Activity";
import { ChatIsland } from "./ChatIsland";
import { api, post, put } from "./api";
import { thinkingIs } from "./Thinking";
import { PhoneShell, usePhone, type PhoneTab } from "./phone/Phone";
import type { Ring } from "./phone/Meter";
import { Pair } from "./phone/Pair";
import { ChatView } from "./ChatView";
import { CommandPalette } from "./CommandPalette";
import { useCommands } from "./commands";
import { Games } from "./Games";
import { SearchView } from "./SearchView";
import { Settings, type Place as SettingsPlace, type SettingsAt } from "./Settings";
import { Sidebar } from "./Sidebar";
import { TermDrawer } from "./term/Drawer";
import { SavedDialog } from "./term/Saved";
import type { Tab } from "./term/Term";
import type { SavedTerm, TermInfo } from "../shared/term";
import { PictureViewer } from "./PictureView";
import { UpdateBar } from "./UpdateBar";
import { useUpdates } from "./updates";
import { goneNote, isTest, keepPlace, opening, placeOf, type Opening } from "./start";
import { onServerSettings } from "./ownSettings";
import { setAppView, setFrontApp, setOverlays, setWhere } from "./appViews";
import { conversationNow, talkingChats, useTalking, whenSaid } from "./voice/Talk";
import { i18n } from "./i18n";

export type View =
  | { kind: "chat"; id: string | null }
  | { kind: "search" }
  | { kind: "app"; id: string }
  | { kind: "mail" }
  | { kind: "drive" }
  | { kind: "project"; id: string };

function applyTheme(t: Theme) {
  const vars = themeVars(t),
    root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.scheme = t.scheme;
  // The page wears the solid background: with a picture behind the portal the surfaces are translucent, and something
  // has to be behind them (the picture layer is under everything, above this).
  root.style.background = vars["--bg-solid"];
  document.title = t.brand;
  try {
    localStorage.setItem("portal-theme-vars", JSON.stringify(vars));
  } catch {
    /* storage blocked */
  }
}

export function App() {
  const { t } = useTranslation("common");
  const [settings, setSettings] = useState<SettingsView | null>(null);
  /** This page was opened from another device that isn't paired (server/remote.ts): it pairs first. */
  const [locked, setLocked] = useState(false);
  const phone = usePhone(),
    [phoneTab, setPhoneTab] = useState<PhoneTab>("chat");
  /** How full the main chat's context is: the phone shows it in its top bar. */
  const [ring, setRing] = useState<Ring | null>(null);
  const [models, setModels] = useState<ModelList>({ models: [], sources: [] });
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [view, setView] = useState<View>({ kind: "chat", id: null });
  // Settings are a window over whatever is shown: where it is open (null: closed).
  const [settingsAt, setSettingsAt] = useState<SettingsAt | null>(null);
  const openSettings = useCallback((at: SettingsAt = { place: "local" }) => setSettingsAt(at), []);
  // The first start after an update: Settings opens at Updates once, with what's new marked (the trip planner's way).
  const updatedFrom = useUpdates().state?.updatedFrom;
  useEffect(() => {
    if (updatedFrom !== undefined) openSettings({ place: "updates" });
  }, [updatedFrom, openSettings]);
  const [narrow, setNarrow] = useState(() => localStorage.getItem("portal-side") === "narrow");
  // (A small window folds the left bar to its icons by itself, unless it was opened wide in this window on purpose.)
  const [small, setSmall] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(max-width: 1100px)").matches,
  );
  const [wideAnyway, setWideAnyway] = useState(false);
  useEffect(() => {
    const m = window.matchMedia("(max-width: 1100px)"),
      on = () => {
        setSmall(m.matches);
        if (!m.matches) setWideAnyway(false);
      };
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  const folded = narrow || (small && !wideAnyway);
  const [model, setModelState] = useState(() => localStorage.getItem("portal-model") || "");
  // Apps opened so far stay loaded behind the other views; `go` is what an app's page starts with (a trip to open, a
  // route to import), and a new `key` loads it afresh.
  const [frames, setFrames] = useState<Record<string, { key: number; go: string }>>({});
  const framesNow = useRef(frames);
  framesNow.current = frames;
  const frameRefs = useRef<Record<string, HTMLIFrameElement | null>>({});
  // An app's page says when it's up (and so knows it is inside the portal): by app, the `key` of the page that said
  // so. One that loaded but never says it is a version from before it could be embedded.
  const [ready, setReady] = useState<Record<string, number>>({});
  const [silent, setSilent] = useState<Record<string, number>>({});
  // The chat view starts afresh when another chat is opened, but not when a new chat gets its id part way through
  // its first answer.
  const [games, setGames] = useState(false);
  // Mail, once opened, stays loaded behind the other views; `mailTarget` is an email a card asked to be shown.
  const [mailOpened, setMailOpened] = useState(false);
  const [mailTarget, setMailTarget] = useState<MailTarget | null>(null);
  // Drive (src/drive/), the same: loaded when first opened, then kept.
  const [driveOpened, setDriveOpened] = useState(false);
  const [chatKey, setChatKey] = useState(0);
  // The chat stays loaded behind the other views (an answer still being written goes on), so its id is kept on its own.
  const [chatId, setChatId] = useState<string | null>(null);
  // A chat in conversation mode (voice/Talk.tsx) isn't dropped when another chat or a new one takes its place: it stays
  // loaded, hidden, and the conversation goes on from there, shown in the island (ChatIsland.tsx); going back to it
  // shows it as it is. It's let go when the conversation ends. (A project with such a chat is kept the same way.)
  const [parked, setParked] = useState<{ key: number; id: string } | null>(null);
  const [parkedProject, setParkedProject] = useState("");
  const keys = useRef(0);
  const talking = useTalking();
  /** The main chat view shows `id` (null: a new chat), keeping a chat in conversation mode loaded. */
  const showChat = (id: string | null) => {
    const keep = chatId && talkingChats().has(chatId) ? { key: chatKey, id: chatId } : null;
    if (id && parked?.id === id) {
      setParked(keep);
      setChatKey(parked.key);
      setChatId(id);
      return;
    }
    if (keep) setParked(keep);
    setChatKey(++keys.current);
    setChatId(id);
  };
  // Projects: the one opened last stays loaded behind the other views, like the chat; a chat of it to bring to the
  // front, "new chat" asked for from the left bar, and the chat in front there (the left bar marks it).
  const [projectId, setProjectId] = useState("");
  const [projectShow, setProjectShow] = useState<{ chat?: string; file?: string; n: number } | null>(null);
  const projectNow = useRef(projectId);
  projectNow.current = projectId;
  /** The open chat, when it works in a folder and isn't in a project: it can become one (the left bar offers it). */
  const [canBeProject, setCanBeProject] = useState("");
  const openProject = useCallback((id: string, chat?: string, file?: string) => {
    // (The project shown so far has the chat the person talks with: it stays loaded behind, see `parked`.)
    const was = projectNow.current;
    setParkedProject((p) =>
      was && was !== id && [...talkingChats()].some((c) => byChatNow.current.get(c)?.project === was)
        ? was
        : p === id
          ? ""
          : p,
    );
    setProjectId(id);
    if (chat || file)
      setProjectShow((was) => ({ ...(chat ? { chat } : {}), ...(file ? { file } : {}), n: (was?.n || 0) + 1 }));
    // (Another project without a chat to show: one meant for the last one isn't shown in it.)
    else setProjectShow((was) => (was && id !== projectNow.current ? null : was));
    setView({ kind: "project", id });
  }, []);
  const pj = useProjects((chat, project) => {
    if (project) openProject(project, chat);
    else goRef.current({ kind: "chat", id: chat });
  });
  const byChatNow = useRef(pj.byChat);
  byChatNow.current = pj.byChat;
  // (The conversation ended: what was kept for it is let go.)
  useEffect(() => {
    if (parked && !talking.has(parked.id)) setParked(null);
    if (parkedProject && ![...talking].some((c) => pj.byChat.get(c)?.project === parkedProject)) setParkedProject("");
  }); // (every render: `talking` is the same set, changed in place)
  const go = (v: View) => {
    // (A chat that belongs to a project is shown there, with the project's other chats.)
    const of = v.kind === "chat" && v.id ? pj.byChat.get(v.id) : undefined;
    if (of) return openProject(of.project, of.id);
    if (v.kind === "project") return openProject(v.id);
    if (v.kind === "chat" && (v.id !== chatId || v.id === null)) showChat(v.id);
    setView(v);
  };
  const goRef = useRef(go);
  goRef.current = go;
  /** "New project": the folder is picked, and the project is made and shown. */
  const [pickingFolder, setPickingFolder] = useState<string[] | null>(null);
  const newProject = () => {
    api<CodeInfo>("/api/code").then(
      (i) => setPickingFolder(i.recent || []),
      () => setPickingFolder([]),
    );
  };
  const [projectNote, setProjectNote] = useState("");
  const makeProject = async (folder: string) => {
    setPickingFolder(null);
    try {
      const p = await post<{ id: string }>("/api/projects", { folder });
      pj.refresh();
      openProject(p.id);
    } catch (e) {
      setProjectNote(t("app.projectFailed", { error: (e as Error).message }));
      setTimeout(() => setProjectNote(""), 8000);
    }
  };
  const deleteProject = async (p: ProjectSummary) => {
    if (
      !(await askConfirm({
        ask: t("app.removeProjectConfirm", { name: p.name }),
        ok: t("actions.remove"),
        danger: true,
      }))
    )
      return;
    await api(`/api/projects/${p.id}`, { method: "DELETE" }).catch(() => {});
    if (projectId === p.id) {
      setProjectId("");
      if (view.kind === "project") setView({ kind: "chat", id: null });
    }
    pj.refresh();
    refreshChats();
  };
  const shownProject = pj.projects.find((p) => p.id === projectId);

  // The terminal drawer at the bottom of the page (server/term.ts keeps the sessions): whether it's open (remembered),
  // what the sidebar asked to bring to the front, the terminals kept in the sidebar, the sessions running (their dots),
  // and the dialog for keeping one.
  const [termOpen, setTermOpen] = useState(() => localStorage.getItem("term-open") === "1");
  const [termFocus, setTermFocus] = useState<{ id: string; n: number } | null>(null);
  const [termSaved, setTermSaved] = useState<SavedTerm[]>([]);
  const [termSessions, setTermSessions] = useState<TermInfo[]>([]);
  /** Which saved terminals keep a password (their ids — never the passwords). */
  const [termSecrets, setTermSecrets] = useState<string[]>([]);
  const [savedDlg, setSavedDlg] = useState<{ entry?: SavedTerm; tab?: Tab } | null>(null);
  const toggleTerm = useCallback(
    () =>
      setTermOpen((o) => {
        localStorage.setItem("term-open", o ? "0" : "1");
        return !o;
      }),
    [],
  );
  const foldTerm = () => {
    setTermOpen(false);
    localStorage.setItem("term-open", "0");
  };
  /** A saved terminal from the sidebar: its session brought to the front, or started, in the drawer. */
  const openSavedTerm = (t: SavedTerm) => {
    setTermFocus((was) => ({ id: t.id, n: (was?.n || 0) + 1 }));
    if (!termOpen) {
      setTermOpen(true);
      localStorage.setItem("term-open", "1");
    }
  };
  const removeSavedTerm = async (s: SavedTerm) => {
    if (
      !(await askConfirm({
        ask: t("app.removeTerminalConfirm", { name: s.name }),
        ok: t("actions.remove"),
        danger: true,
      }))
    )
      return;
    await api(`/api/term/saved/${s.id}`, { method: "DELETE" }).catch(() => {});
    setTermSaved((list) => list.filter((e) => e.id !== s.id));
    setTermSecrets((ids) => ids.filter((x) => x !== s.id));
  };
  // The kept terminals, their passwords' ids, and the running sessions, looked at now and then (the sidebar's dots,
  // and what a reload finds).
  useEffect(() => {
    const poll = () => {
      api<{ saved: SavedTerm[] }>("/api/term/saved")
        .then((r) => setTermSaved(r.saved))
        .catch(() => {});
      api<{ sessions: TermInfo[] }>("/api/term")
        .then((r) => setTermSessions(r.sessions))
        .catch(() => {});
      api<{ ids: string[] }>("/api/term/secrets")
        .then((r) => setTermSecrets(r.ids))
        .catch(() => {});
    };
    poll();
    const t = setInterval(poll, 5000);
    return () => clearInterval(t);
  }, []);
  // The folder a new terminal starts in: the project's when one is shown, the open chat's when it works in a folder.
  const [chatFolder, setChatFolder] = useState("");
  useEffect(() => {
    if (view.kind !== "chat" || !chatId) {
      setChatFolder("");
      return;
    }
    let on = true;
    api<{ code?: { folder: string } }>(`/api/chats/${chatId}`)
      .then((c) => {
        if (on) setChatFolder(c.code?.folder || "");
      })
      .catch(() => {});
    return () => {
      on = false;
    };
  }, [view.kind, chatId]);
  const termFolder = view.kind === "project" ? shownProject?.folder || "" : chatFolder;
  const liveTerms = useMemo(
    () => Object.fromEntries(termSessions.filter((s) => s.savedId && s.alive).map((s) => [s.savedId!, true])),
    [termSessions],
  );

  const refreshChats = useCallback(
    () =>
      api<ChatSummary[]>("/api/chats")
        .then(setChats)
        .catch(() => {}),
    [],
  );
  // (A chat at work that the list doesn't have, nor a project: one another chat started, server/own/chats.ts.)
  const unlisted = Object.keys(pj.runs)
    .filter((id) => !pj.byChat.has(id) && !chats.some((c) => c.id === id))
    .join("|");
  useEffect(() => {
    if (unlisted) refreshChats();
  }, [unlisted, refreshChats]);
  const noModels = useRef(true);
  const refreshModels = useCallback(
    () =>
      api<ModelList>("/api/models")
        .then((m) => {
          noModels.current = !m.models.length;
          setModels(m);
        })
        .catch(() => {}),
    [],
  );
  /** Until when the apps are asked about every second: while one that the portal starts isn't answering yet. */
  const waitingForApps = useRef(Date.now() + 90_000);
  /** The addresses of the apps the portal starts itself (null: the settings aren't read yet). */
  const startable = useRef<string[] | null>(null);
  const [appsIn, setAppsIn] = useState(false);
  const refreshApps = useCallback(
    () =>
      api<AppInfo[]>("/api/apps")
        .then((list) => {
          // (All that should be up are: back to looking now and then.)
          if (startable.current && !list.some((a) => a.enabled && !a.running && startable.current!.includes(a.url)))
            waitingForApps.current = 0;
          setApps(list);
          setAppsIn(true);
        })
        .catch(() => {}),
    [],
  );

  // What shows first (src/start.ts: the address, else this tab's own memory on a reload, else Settings → When it
  // opens). A chat or an app is looked up before it's shown, with "Opening…" in its place meanwhile, so a new chat never
  // shows first and then jumps; one that's gone gives a new chat and a line saying why.
  const [waiting, setWaiting] = useState<Opening | null>(null);
  const [startNote, setStartNote] = useState<Opening | null>(null);
  const begun = useRef(false);
  const instead = (o: Opening) => {
    setWaiting(null);
    goRef.current({ kind: "chat", id: null });
    setStartNote(o);
    setTimeout(() => setStartNote(null), 9000);
  };
  const arrive = (o: Opening) => {
    const v = o.view;
    begun.current = true;
    if (v.kind === "project") {
      openProject(v.id);
      // (It shows "Opening the project…" until the list has it; one that's gone isn't waited for.)
      fetch(`/api/projects/${encodeURIComponent(v.id)}`).then(
        (r) => {
          if (r.status === 404) instead(o);
        },
        () => {},
      );
    } else if ((v.kind === "chat" && v.id) || v.kind === "app" || v.kind === "mail" || v.kind === "drive") {
      setWaiting(o);
      setView(v);
    } else go(v);
  };
  const arriveRef = useRef(arrive);
  arriveRef.current = arrive;
  // A chat: shown where it belongs (its project, with its other chats).
  useEffect(() => {
    const v = waiting?.view;
    if (v?.kind !== "chat" || !v.id) return;
    let on = true;
    fetch(`/api/chats/${encodeURIComponent(v.id)}`).then(
      async (r) => {
        if (!on) return;
        if (r.status === 404) return instead(waiting!);
        const c = r.ok ? ((await r.json().catch(() => null)) as { project?: string } | null) : null;
        setWaiting(null);
        if (c?.project) {
          const project = c.project;
          openProject(project, v.id!);
          fetch(`/api/projects/${encodeURIComponent(project)}`).then(
            (p) => {
              if (p.status === 404) goRef.current({ kind: "chat", id: v.id });
            },
            () => {},
          );
        } else goRef.current({ kind: "chat", id: v.id });
      },
      () => {
        if (on) {
          setWaiting(null);
          goRef.current({ kind: "chat", id: v.id });
        }
      },
    );
    return () => {
      on = false;
    };
  }, [waiting]); // eslint-disable-line react-hooks/exhaustive-deps
  // An app (Mail too): once the apps are listed.
  useEffect(() => {
    const v = waiting?.view;
    if (!appsIn || (v?.kind !== "app" && v?.kind !== "mail" && v?.kind !== "drive")) return;
    const id = v.kind === "mail" ? "mail" : v.kind === "drive" ? "drive" : v.id,
      app = apps.find((a) => a.id === id);
    if (!app || !app.enabled || (id === "mail" && !app.running)) return instead(waiting!);
    setWaiting(null);
    openApp(id);
  }, [waiting, appsIn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Somebody changes the address of an open tab (or follows a link to a place in it): it goes there.
  useEffect(() => {
    const on = () => {
      const v = placeOf(location.hash);
      if (v) arriveRef.current({ view: v, from: "address" });
    };
    addEventListener("hashchange", on);
    return () => removeEventListener("hashchange", on);
  }, []);
  // A chat the person asked to take them somewhere (server/own/chats.ts, go_to; ChatView passes it on when it's in
  // sight): a place the server found to be there, so it's simply gone to.
  const [searchQuery, setSearchQuery] = useState<{ q: string; n: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const to = (e as CustomEvent<GoPlace>).detail;
      if (!to || typeof to !== "object") return;
      if (to.kind === "project") openProject(to.id, to.chat, to.file);
      else if (to.kind === "chat") goRef.current({ kind: "chat", id: to.id });
      else if (to.kind === "new-chat") goRef.current({ kind: "chat", id: null });
      else if (to.kind === "app") openAppRef.current(to.id, to.target);
      else if (to.kind === "mail") openAppRef.current("mail");
      else if (to.kind === "search") {
        setSearchQuery((was) => ({ q: to.query || "", n: (was?.n || 0) + 1 }));
        goRef.current({ kind: "search" });
      } else if (to.kind === "settings")
        openSettings({
          place: to.place as SettingsPlace,
          ...(to.local ? { local: to.local as SettingsAt["local"] } : {}),
        });
      else if (to.kind === "terminal") {
        setTermOpen(true);
        localStorage.setItem("term-open", "1");
      }
    };
    addEventListener("archmarshal-go", on);
    return () => removeEventListener("archmarshal-go", on);
  }, [openProject, openSettings]);
  // Where the person is: kept by this tab and in the address, and (not a test's chat or project, nor one that isn't
  // known yet) as where this browser left off. Settings isn't a place: it's a window over one.
  // Which app is in front, for what a turn tells the model is on screen (appViews.ts).
  useEffect(() => {
    setFrontApp(
      waiting
        ? ""
        : view.kind === "app"
          ? view.id
          : view.kind === "mail"
            ? "mail"
            : view.kind === "drive"
              ? "drive"
              : "",
    );
  }, [view, waiting]);
  // And where the person is, by name, for the model of a turn: "which app am I in?" has an answer (appViews.ts).
  useEffect(() => {
    if (waiting) return;
    setWhere(
      view.kind === "chat"
        ? { kind: "chat", ...(view.id ? { id: view.id, name: chats.find((c) => c.id === view.id)?.title || "" } : {}) }
        : view.kind === "project"
          ? { kind: "project", id: view.id, name: pj.projects.find((p) => p.id === view.id)?.name || "" }
          : view.kind === "app"
            ? { kind: "app", id: view.id, name: apps.find((a) => a.id === view.id)?.name || view.id }
            : view.kind === "drive"
              ? { kind: "app", id: "drive", name: "Drive" }
              : { kind: view.kind },
    );
  }, [view, waiting, chats, pj.projects, apps]);
  useEffect(() => {
    setOverlays({ terminal: termOpen });
  }, [termOpen]);
  useEffect(() => {
    if (!begun.current || waiting) return;
    const title =
      view.kind === "chat" && view.id
        ? chats.find((c) => c.id === view.id)?.title
        : view.kind === "project"
          ? pj.projects.find((p) => p.id === view.id)?.name
          : view.kind === "app"
            ? apps.find((a) => a.id === view.id)?.name
            : "";
    keepPlace(view, title === undefined || isTest(title));
  }, [view, waiting, chats, pj.projects, apps]);

  // A chat changed a setting kept on the server, as the person allowed (src/ownSettings.ts): read again, the look too.
  useEffect(() => {
    if (settings) thinkingIs(settings, (s) => setSettings((was) => (was ? { ...s, theme: was.theme } : s)));
  }, [settings]);
  useEffect(
    () =>
      onServerSettings(() => {
        api<SettingsView>("/api/settings")
          .then(setSettings)
          .catch(() => {});
        refreshModels();
      }),
    [refreshModels],
  );
  useEffect(() => {
    api<SettingsView>("/api/settings").then(
      (s) => {
        setSettings(s);
        if (!begun.current) arriveRef.current(opening(s.start));
      },
      () => {
        if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) setLocked(true);
      },
    );
    refreshChats();
    refreshModels();
    refreshApps();
    // Whether an app is running shows in the sidebar: looked at again now and then, and every second while one that
    // starts with the portal isn't up yet (the first minutes after the page opens, or after Start).
    let last = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - last >= (waitingForApps.current > Date.now() ? 1000 : 15000)) {
        last = Date.now();
        refreshApps();
      }
    }, 500);
    // No models yet (Ollama was still starting when the page opened, or the server was): looked for again until there are.
    const again = setInterval(() => {
      if (noModels.current) refreshModels();
    }, 4000);
    return () => {
      clearInterval(timer);
      clearInterval(again);
    };
  }, [refreshChats, refreshModels, refreshApps]);

  // Mail: how many conversations are unread, counted every minute once an account is connected (the number beside
  // Mail in the sidebar). When there are more than before and alerts are on (Mail's left bar), the newest is announced.
  const hasMail = apps.some((a) => a.id === "mail" && a.running);
  const [mailUnread, setMailUnread] = useState(0);
  const unreadWas = useRef(-1);
  useEffect(() => {
    if (!hasMail) return;
    const count = async () => {
      const total = (await api<{ total: number }>("/api/mail/unread").catch(() => null))?.total;
      if (total == null) return;
      const more = unreadWas.current >= 0 && total > unreadWas.current;
      unreadWas.current = total;
      setMailUnread(total);
      if (
        !more ||
        localStorage.getItem("portal-mail-notify") !== "on" ||
        typeof Notification === "undefined" ||
        Notification.permission !== "granted"
      )
        return;
      const newest = (
        await api<{ threads: { from: string; subject: string }[] }>(
          `/api/mail?${new URLSearchParams({ q: "in:inbox is:unread" })}`,
        ).catch(() => null)
      )?.threads[0];
      const shown = new Notification(newest ? newest.from : i18n.t("common:app.newMail"), {
        body: newest ? newest.subject : i18n.t("common:app.unreadMail", { count: total }),
        tag: "portal-mail",
      });
      shown.onclick = () => {
        window.focus();
        setMailOpened(true);
        setView({ kind: "mail" });
        shown.close();
      };
    };
    count();
    const timer = setInterval(count, 60_000);
    return () => clearInterval(timer);
  }, [hasMail]);
  // What the chat's mail tools ask Mail to do (src/mailDesk.ts): Mail is loaded for it, and comes to the front when the
  // turn is the person's own message (in the tab they're looking at).
  useEffect(
    () =>
      hasMail
        ? listenDesk((cmd) => {
            if (cmd.do !== "report") setMailOpened(true);
            if (cmd.front && document.visibilityState === "visible") {
              if (conversationNow()) void whenSaid().then(() => openAppRef.current("mail"));
              else openAppRef.current("mail");
            }
          })
        : undefined,
    [hasMail],
  );

  const theme = settings?.theme;
  const sendTheme = useCallback(
    (frame: HTMLIFrameElement | null | undefined) => {
      if (theme && frame?.contentWindow)
        frame.contentWindow.postMessage({ type: "portal-theme", css: appThemeCss(theme), scheme: theme.scheme }, "*");
    },
    [theme],
  );
  // The theme reaches the page at once, and every embedded app as it changes.
  useEffect(() => {
    if (theme) {
      applyTheme(theme);
      Object.values(frameRefs.current).forEach(sendTheme);
    }
  }, [theme, sendTheme]);
  // What an app's page tells the portal: that it's up (it's sent the theme then, in case it changed since the page was
  // served), or that its own model settings were asked for, which are the portal's.
  const activity = useActivity(),
    { fromPage, pageGone } = activity;
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const app = String(e.data?.app || ""),
        frame = frameRefs.current[app];
      if (!frame || e.source !== frame.contentWindow) return;
      // What it's busy with, for the ring in the sidebar and the island (Activity.tsx).
      if (e.data?.type === "portal-activity") fromPage(app, e.data);
      // What it shows now (docs/apps.md, "What is on screen"), for the chats' turns and its tools.
      if (e.data?.type === "portal-view") setAppView(app, e.data.view);
      if (e.data?.type === "portal-app-ready") {
        setAppView(app, null);
        pageGone(app);
        setReady((r) => ({ ...r, [app]: framesNow.current[app]?.key ?? 0 }));
        sendTheme(frame);
      }
      if (e.data?.type === "portal-open-settings") openSettings();
    };
    addEventListener("message", onMessage);
    return () => removeEventListener("message", onMessage);
  }, [sendTheme, fromPage, pageGone, openSettings]);

  // The model that answers: the one picked last, else the default from Settings, else the first that can use tools.
  const activeModel = useMemo(() => {
    const ids = models.models.map((m) => m.id);
    if (ids.includes(model)) return model;
    if (settings && ids.includes(settings.ai.defaultModel)) return settings.ai.defaultModel;
    return models.models.find((m) => m.tools)?.id || ids[0] || "";
  }, [model, models, settings]);
  const setModel = (id: string) => {
    setModelState(id);
    localStorage.setItem("portal-model", id);
  };

  // Theme changes show at once and are saved a moment later (dragging a colour sends many).
  const saveTimer = useRef(0);
  const setTheme = (next: Theme) => {
    setSettings((s) => (s ? { ...s, theme: next } : s));
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      put("/api/settings", { theme: next }).catch(() => {});
    }, 400);
  };

  /** Shows an app's page; with `target`, on whatever the app handed over to be shown (an "open" button on a card, a
   *  tool's `open`). A page that's already up is just told; one that isn't is loaded with it in its address. */
  const openApp = (id: string, target?: unknown) => {
    // Skills have no page: a card's "Open Skills settings" shows the settings there.
    if (id === "skills") return openSettings({ place: "skills" });
    // Mail is part of the portal: its page is a view of its own, loaded when first opened.
    if (id === "mail") {
      // (An email to show, or a draft to open for writing: what a mail card's button carries.)
      const t = target as Omit<MailTarget, "n"> | undefined;
      if (
        t &&
        typeof t === "object" &&
        ((typeof t.account === "string" && typeof t.id === "string") || (t.compose && typeof t.compose === "object"))
      )
        setMailTarget((was) => ({ ...t, n: (was?.n || 0) + 1 }));
      setMailOpened(true);
      return setView({ kind: "mail" });
    }
    if (id === "drive") {
      setDriveOpened(true);
      return setView({ kind: "drive" });
    }
    const frame = frameRefs.current[id],
      now = frames[id],
      app = apps.find((a) => a.id === id);
    // One that isn't running and that the portal knows how to start is started, and shown as soon as it answers.
    if (app && !app.running && !restarting && settings?.apps.some((e) => e.url === app.url && e.start)) {
      setView({ kind: "app", id });
      return void startShown(app);
    }
    if (target !== undefined && now && ready[id] === now.key && frame?.contentWindow)
      frame.contentWindow.postMessage({ type: "portal-open", target }, "*");
    else if (target !== undefined || !now)
      setFrames((f) => ({
        ...f,
        [id]: {
          key: (f[id]?.key || 0) + 1,
          go: target === undefined ? "" : `#portal-open=${encodeURIComponent(JSON.stringify(target))}`,
        },
      }));
    setView({ kind: "app", id });
  };
  /** Start from the bar above an app's page: an app that isn't running is started the way Settings → Apps says. */
  const openAppRef = useRef(openApp);
  openAppRef.current = openApp;
  const startShown = async (a: AppInfo) => {
    setRestarting(a.id);
    setRestartNote("");
    waitingForApps.current = Date.now() + 30_000;
    try {
      await post("/api/apps/start", { url: a.url });
      await refreshApps();
      reload(a.id);
    } catch (e) {
      setRestartNote((e as Error).message.split("\n")[0]);
    }
    setRestarting("");
    setTimeout(() => setRestartNote(""), 8000);
  };
  const reload = (id: string) => {
    pageGone(id);
    refreshApps();
    setFrames((f) => ({ ...f, [id]: { key: (f[id]?.key || 0) + 1, go: "" } }));
  };
  /** Restart from the bar above an app's page: the app is asked to restart itself, and its page is loaded afresh. */
  const [restarting, setRestarting] = useState("");
  const [restartNote, setRestartNote] = useState("");
  const restartApp = async (a: AppInfo) => {
    setRestarting(a.id);
    setRestartNote("");
    try {
      const r = await post<{ rebuilt: boolean }>("/api/apps/restart", { url: a.url });
      setRestartNote(r.rebuilt ? t("app.rebuiltRestarted") : t("app.restarted"));
      reload(a.id);
    } catch (e) {
      setRestartNote((e as Error).message);
    }
    setRestarting("");
    setTimeout(() => setRestartNote(""), 8000);
  };
  const toggleNarrow = () => {
    if (small && !narrow) return setWideAnyway((w) => !w);
    setNarrow((n) => {
      localStorage.setItem("portal-side", n ? "wide" : "narrow");
      return !n;
    });
  };
  // The frame's commands (commands.ts; Ctrl+Shift+P lists them). A code view's own come first where it's shown: Ctrl+B
  // there folds its files, and elsewhere the left bar.
  useCommands(null, {
    "window.reload": () => location.reload(),
    "view.sidebar": toggleNarrow,
    "view.leftBar": toggleNarrow,
    "view.terminal": toggleTerm,
    "chat.new": () => go({ kind: "chat", id: null }),
    "games.toggle": () => {
      void api<{ on: boolean }>("/api/games")
        .then((g) => post("/api/games/now", { on: !g.on }))
        .catch(() => {});
    },
    "settings.open": () => openSettings(),
    "settings.usage": () => openSettings({ place: "usage" }),
    "settings.keys": () => openSettings({ place: "keys" }),
    "settings.lsp": () => openSettings({ place: "lsp" }),
    "settings.editor": () => openSettings({ place: "editor" }),
  });

  if (locked) return <Pair />;
  if (!settings) return null;
  const mailView = (hidden: boolean) => (
    <MailView
      hidden={hidden}
      phone={phone}
      target={mailTarget}
      models={models}
      model={activeModel}
      onModel={setModel}
      scheme={settings.theme.scheme}
      unread={mailUnread}
      onSettings={() => openSettings({ place: "accounts" })}
      onView={(view) => setAppView("mail", view)}
      chat={(side, key, hidden) => (
        <ChatView
          key={`side-${key}`}
          hidden={hidden}
          chatId={null}
          theme={settings.theme}
          models={models}
          model={activeModel}
          onModel={setModel}
          apps={apps}
          side={side}
          onChat={refreshChats}
          onChanged={refreshChats}
          onOpenApp={openApp}
          onOpenSettings={(at) => openSettings(at?.place ? at : undefined)}
          onAppChanged={() => {}}
        />
      )}
    />
  );
  const mainChat = (hidden: boolean) => (
    <ChatView
      key={chatKey}
      onRing={phone ? setRing : undefined}
      hidden={hidden}
      chatId={chatId}
      theme={settings.theme}
      models={models}
      model={activeModel}
      onModel={setModel}
      apps={apps}
      onChat={(id) => {
        setChatId(id);
        setView((v) => (v.kind === "chat" ? { kind: "chat", id } : v));
        refreshChats();
      }}
      onChanged={refreshChats}
      onOpenApp={openApp}
      onOpenSettings={(at) => openSettings(at?.place ? at : undefined)}
      run={chatId ? pj.runs[chatId] : undefined}
      onCanBeProject={(id) => setCanBeProject(id || "")}
      onProject={(id) => {
        const was = chatId;
        pj.refresh();
        setCanBeProject("");
        setChatKey(++keys.current);
        setChatId(null);
        openProject(id, was || undefined);
      }}
      onAppChanged={(id) => frameRefs.current[id]?.contentWindow?.postMessage({ type: "portal-refresh" }, "*")}
    />
  );
  const settingsDialog = settingsAt && (
    <Settings
      at={settingsAt}
      settings={settings}
      models={models}
      apps={apps}
      onModels={refreshModels}
      onTheme={setTheme}
      onClose={() => setSettingsAt(null)}
      onRestarted={(id) => {
        refreshApps();
        if (frames[id]) reload(id);
      }}
      onSaved={(s) => {
        setSettings((was) => (was ? { ...s, theme: was.theme } : s));
        refreshModels();
        refreshApps();
      }}
    />
  );
  // The picture behind the portal (Settings → Theme), the one for the scheme in use.
  const wp = settings.theme.wallpaper,
    wallUrl = (settings.theme.scheme === "dark" ? wp.dark : wp.light) || "";
  const wall = wallUrl && (
    <div
      className="wall"
      aria-hidden="true"
      style={{
        backgroundImage: `url("${wallUrl}")`,
        backgroundSize: wp.fit === "tile" ? "auto" : wp.fit,
        backgroundRepeat: wp.fit === "tile" ? "repeat" : "no-repeat",
        backgroundPosition: WALL_POS_CSS[wp.pos],
        ...(wp.blur ? { filter: `blur(${wp.blur}px)`, inset: "-40px" } : {}),
      }}
    />
  );
  // A phone: its own page (phone/Phone.tsx), with the same chat.
  if (phone)
    return (
      <Projects.Provider value={pj}>
        {wall}
        <PhoneShell
          brand={settings.theme.brand}
          chats={chats}
          chatId={chatId}
          tab={phoneTab}
          onTab={(tab) => {
            setPhoneTab(tab);
            if (tab === "mail") setMailOpened(true);
          }}
          onChat={(id) => {
            showChat(id);
            setView({ kind: "chat", id });
          }}
          onSettings={() => openSettings()}
          onRename={async (id, title) => {
            await api(`/api/chats/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }).catch(() => {});
            refreshChats();
            pj.refresh();
          }}
          onDelete={async (id) => {
            await api(`/api/chats/${id}`, { method: "DELETE" }).catch(() => {});
            refreshChats();
            pj.refresh();
          }}
          chat={mainChat(false)}
          overlay={settingsDialog}
          model={models.models.find((m) => m.id === activeModel)}
          ring={ring}
          hasMail={hasMail}
          mailUnread={mailUnread}
          mail={hasMail && (mailOpened || phoneTab === "mail") ? mailView(phoneTab !== "mail") : null}
        />
      </Projects.Provider>
    );
  startable.current = settings.apps.filter((e) => e.enabled && e.start?.command).map((e) => e.url);
  const shownApp = view.kind === "app" ? apps.find((a) => a.id === view.id) : undefined;
  const old =
    shownApp &&
    shownApp.running &&
    frames[shownApp.id] &&
    silent[shownApp.id] === frames[shownApp.id].key &&
    ready[shownApp.id] !== frames[shownApp.id].key;

  return (
    <Projects.Provider value={pj}>
      {wall}
      <div className={`shell${folded ? " narrow" : ""}`}>
        <Sidebar
          theme={settings.theme}
          view={view}
          settingsOpen={settingsAt?.place}
          onSettings={openSettings}
          chats={chats}
          apps={apps}
          narrow={folded}
          onNarrow={toggleNarrow}
          onProjectChat={openProject}
          onNewProject={newProject}
          onDeleteProject={deleteProject}
          canBeProject={canBeProject}
          onMakeProject={async (chat) => {
            try {
              const p = await post<{ id: string }>("/api/projects", { fromChat: chat });
              pj.refresh();
              setCanBeProject("");
              setChatKey(++keys.current);
              setChatId(null);
              openProject(p.id, chat);
            } catch (e) {
              setProjectNote(t("app.makeProjectFailed", { error: (e as Error).message }));
              setTimeout(() => setProjectNote(""), 8000);
            }
          }}
          onRenameProject={async (id, name) => {
            await api(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }).catch(() => {});
            pj.refresh();
          }}
          onView={go}
          onOpenApp={openApp}
          badges={{ mail: mailUnread }}
          activity={activity.byApp}
          games={games}
          onGames={() => setGames((g) => !g)}
          onNewChat={() => go({ kind: "chat", id: null })}
          termOpen={termOpen}
          onTerm={toggleTerm}
          savedTerms={termSaved}
          liveTerms={liveTerms}
          onOpenSavedTerm={openSavedTerm}
          onNewSavedTerm={() => setSavedDlg({})}
          onEditSavedTerm={(t) => setSavedDlg({ entry: t })}
          onDeleteSavedTerm={removeSavedTerm}
          onRenameChat={async (id, title) => {
            await api(`/api/chats/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }).catch(() => {});
            refreshChats();
            pj.refresh();
          }}
          onDeleteChat={async (id) => {
            await api(`/api/chats/${id}`, { method: "DELETE" });
            if (chatId === id) {
              setChatKey(++keys.current);
              setChatId(null);
              if (view.kind === "chat") setView({ kind: "chat", id: null });
            }
            if (parked?.id === id) setParked(null);
            refreshChats();
            pj.refresh();
          }}
        />
        {games && <Games onClose={() => setGames(false)} />}
        <div
          className={`page${activity.list.some((x) => x.app !== (view.kind === "app" ? view.id : "")) ? " island-on" : ""}`}
        >
          <UpdateBar brand={settings.theme.brand} />
          <div className="islands">
            <ActivityIsland
              list={activity.list}
              apps={apps}
              hiddenApp={view.kind === "app" ? view.id : ""}
              onOpen={(id) => openApp(id)}
            />
            <ChatIsland chats={chats} />
            {/* a chat out of sight that finished, needs you or failed */}
          </div>
          {waiting && (
            <div className="empty frame-wait">
              <LoaderCircle className="spin" />{" "}
              {waiting.view.kind === "chat"
                ? t("app.openingChat")
                : ((name) => (name ? t("app.openingApp", { name }) : t("app.openingAnApp")))(
                    apps.find(
                      (a) =>
                        a.id ===
                        (waiting.view.kind === "app"
                          ? waiting.view.id
                          : waiting.view.kind === "drive"
                            ? "drive"
                            : "mail"),
                    )?.name,
                  )}
            </div>
          )}
          {startNote && (
            <div className="toasts">
              <div className="toast">
                <span>{goneNote(startNote.view, startNote.from)}</span>
              </div>
            </div>
          )}
          {parked && (
            <ChatView
              key={parked.key}
              hidden
              chatId={parked.id}
              theme={settings.theme}
              models={models}
              model={activeModel}
              onModel={setModel}
              apps={apps}
              onChat={() => refreshChats()}
              onChanged={refreshChats}
              onOpenApp={openApp}
              onOpenSettings={(at) => openSettings(at?.place ? at : undefined)}
              run={pj.runs[parked.id]}
              onAppChanged={(id) => frameRefs.current[id]?.contentWindow?.postMessage({ type: "portal-refresh" }, "*")}
            />
          )}
          {/* the chat talked with, out of sight */}
          {mainChat(view.kind !== "chat" || !!waiting)}
          {/* the chat, kept behind other views */}
          {[pj.projects.find((p) => p.id === parkedProject && p.id !== projectId), shownProject].map(
            (p) =>
              p && (
                <ProjectView
                  key={p.id}
                  onChatsChanged={refreshChats}
                  hidden={view.kind !== "project" || p !== shownProject}
                  project={p}
                  theme={settings.theme}
                  models={models}
                  model={activeModel}
                  apps={apps}
                  show={p === shownProject ? projectShow : null}
                  onOpenApp={openApp}
                  onOpenSettings={(at) => openSettings(at?.place ? at : undefined)}
                  onAppChanged={(id) =>
                    frameRefs.current[id]?.contentWindow?.postMessage({ type: "portal-refresh" }, "*")
                  }
                />
              ),
          )}
          {view.kind === "project" && !shownProject && (
            <div className="empty frame-wait">
              <LoaderCircle className="spin" /> {t("app.openingProject")}
            </div>
          )}
          {pickingFolder && (
            <FolderPicker recent={pickingFolder} onPick={makeProject} onClose={() => setPickingFolder(null)} />
          )}
          {projectNote && (
            <div className="toasts">
              <div className="toast warn">
                <TriangleAlert />
                <span>{projectNote}</span>
              </div>
            </div>
          )}
          {mailOpened && hasMail && mailView(view.kind !== "mail")}
          {driveOpened && <DriveView hidden={view.kind !== "drive"} />}
          {view.kind === "search" && <SearchView query={searchQuery} onOpen={(id) => go({ kind: "chat", id })} />}
          {settingsDialog}
          {shownApp && (
            <div className="frame-bar">
              <b>{shownApp.name}</b>
              <span className={`state ${shownApp.running ? "up" : "down"}`}>
                {shownApp.running
                  ? shownApp.version
                    ? t("app.runningVersion", { version: shownApp.version })
                    : t("app.running")
                  : t("app.notRunning")}
              </span>
              {old && (
                <span className="frame-warn">
                  <TriangleAlert /> {t("app.oldPage", { brand: settings.theme.brand })}
                </span>
              )}
              <span className="fill" />
              {restartNote && <span className="muted">{restartNote}</span>}
              {!shownApp.running && settings.apps.some((e) => e.url === shownApp.url && e.start) && (
                <button
                  className="link-btn"
                  disabled={!!restarting}
                  title={t("app.startTip")}
                  onClick={() => startShown(shownApp)}
                >
                  <Play /> {restarting ? t("app.starting") : t("app.start")}
                </button>
              )}
              {shownApp.restart && shownApp.running && (
                <button
                  className="link-btn"
                  disabled={!!restarting}
                  title={t("app.restartTip")}
                  onClick={() => restartApp(shownApp)}
                >
                  <RotateCw className={restarting ? "spin" : ""} />{" "}
                  {restarting ? t("app.restarting") : t("app.restart")}
                </button>
              )}
              <button className="link-btn" onClick={() => reload(shownApp.id)}>
                <RefreshCw /> {t("app.reload")}
              </button>
              <a className="link-btn" href={shownApp.url} target="_blank" rel="noreferrer">
                <ExternalLink /> {t("app.openOwn")}
              </a>
            </div>
          )}
          {shownApp && !frames[shownApp.id] && (
            <div className="empty frame-wait">
              {restarting === shownApp.id ? (
                <>
                  <LoaderCircle className="spin" /> {t("app.startingApp", { name: shownApp.name })}
                </>
              ) : (
                restartNote || t("app.appNotRunning", { name: shownApp.name })
              )}
            </div>
          )}
          {apps
            .filter((a) => frames[a.id] && a.frameUrl)
            .map((a) => {
              const key = frames[a.id].key;
              // (Its name as aria-label, not title: a title shows as the browser's tooltip wherever the pointer rests on the app.)
              return (
                <iframe
                  key={`${a.id}-${key}`}
                  className="frame"
                  aria-label={a.name}
                  hidden={!(view.kind === "app" && view.id === a.id)}
                  ref={(el) => {
                    frameRefs.current[a.id] = el;
                  }}
                  src={a.frameUrl + frames[a.id].go}
                  onLoad={(e) => {
                    sendTheme(e.currentTarget);
                    setTimeout(() => setSilent((s) => ({ ...s, [a.id]: key })), 6000);
                  }}
                />
              );
            })}
        </div>
        <TermDrawer
          open={termOpen}
          onClose={foldTerm}
          folder={termFolder}
          focus={termFocus}
          secrets={termSecrets}
          sessions={termSessions}
          onSave={(tab) => setSavedDlg({ entry: termSaved.find((e) => e.id === tab.savedId), tab })}
        />
        {savedDlg && (
          <SavedDialog
            entry={savedDlg.entry}
            tab={savedDlg.tab}
            hasSecret={!!savedDlg.entry && termSecrets.includes(savedDlg.entry.id)}
            onSaved={setTermSaved}
            onSecrets={setTermSecrets}
            onClose={() => setSavedDlg(null)}
          />
        )}
        <PictureViewer />
        <CommandPalette />
      </div>
    </Projects.Provider>
  );
}
