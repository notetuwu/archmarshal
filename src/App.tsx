// The frame around everything: the sidebar, and next to it the chat, an embedded app, search, settings or the theme.
// It holds what every view shares: the settings (with the theme), the models, the apps and the list of chats.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CodeInfo } from "../shared/code";
import type { ProjectSummary } from "../shared/projects";
import { FolderPicker } from "./code/FolderPicker";
import { ProjectView } from "./projects/ProjectView";
import { Projects, useProjects } from "./projects/runs";
import { ExternalLink, LoaderCircle, Play, RefreshCw, RotateCw, TriangleAlert } from "lucide-react";
import { appThemeCss, themeVars, WALL_POS_CSS, type Theme } from "../shared/theme";
import type { AppInfo, ChatSummary, Focus, ModelList, SettingsView } from "../shared/types";
import { MailView, type MailTarget } from "./MailView";
import { ActivityIsland, useActivity } from "./Activity";
import { ChatIsland } from "./ChatIsland";
import { api, post, put } from "./api";
import { ChatView } from "./ChatView";
import { CommandPalette } from "./CommandPalette";
import { useCommands } from "./commands";
import { Games } from "./Games";
import { SearchView } from "./SearchView";
import { Settings, type SettingsAt } from "./Settings";
import { Sidebar } from "./Sidebar";
import { TermDrawer } from "./term/Drawer";
import { SavedDialog } from "./term/Saved";
import type { Tab } from "./term/Term";
import type { SavedTerm, TermInfo } from "../shared/term";
import { PictureViewer } from "./PictureView";
import { UpdateBar } from "./UpdateBar";
import { useUpdates } from "./updates";

export type View = { kind: "chat"; id: string | null } | { kind: "search" } | { kind: "app"; id: string } | { kind: "mail" } | { kind: "project"; id: string };

function applyTheme(t: Theme) {
  const vars = themeVars(t), root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.scheme = t.scheme;
  // The page wears the solid background: with a picture behind the portal the surfaces are translucent, and something
  // has to be behind them (the picture layer is under everything, above this).
  root.style.background = vars["--bg-solid"];
  document.title = t.brand;
  try { localStorage.setItem("portal-theme-vars", JSON.stringify(vars)); } catch { /* storage blocked */ }
}

export function App() {
  const [settings, setSettings] = useState<SettingsView | null>(null);
  const [models, setModels] = useState<ModelList>({ models: [], sources: [] });
  const [apps, setApps] = useState<AppInfo[]>([]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [view, setView] = useState<View>({ kind: "chat", id: null });
  // Settings are a window over whatever is shown: where it is open (null: closed).
  const [settingsAt, setSettingsAt] = useState<SettingsAt | null>(null);
  const openSettings = useCallback((at: SettingsAt = { place: "local" }) => setSettingsAt(at), []);
  // The first start after an update: Settings opens at Updates once, with what's new marked (the trip planner's way).
  const updatedFrom = useUpdates().state?.updatedFrom;
  useEffect(() => { if (updatedFrom !== undefined) openSettings({ place: "updates" }); }, [updatedFrom, openSettings]);
  const [narrow, setNarrow] = useState(() => localStorage.getItem("portal-side") === "narrow");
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
  const [chatKey, setChatKey] = useState(0);
  // The chat stays loaded behind the other views (an answer still being written goes on), so its id is kept on its own.
  const [chatId, setChatId] = useState<string | null>(null);
  // Projects: the one opened last stays loaded behind the other views, like the chat; a chat of it to bring to the
  // front, "new chat" asked for from the left bar, and the chat in front there (the left bar marks it).
  const [projectId, setProjectId] = useState("");
  const [projectShow, setProjectShow] = useState<{ chat: string; n: number } | null>(null);
  /** The open chat, when it works in a folder and isn't in a project: it can become one (the left bar offers it). */
  const [canBeProject, setCanBeProject] = useState("");
  const openProject = useCallback((id: string, chat?: string) => {
    setProjectId(id);
    if (chat) setProjectShow((was) => ({ chat, n: (was?.n || 0) + 1 }));
    setView({ kind: "project", id });
  }, []);
  const pj = useProjects((chat, project) => { if (project) openProject(project, chat); else goRef.current({ kind: "chat", id: chat }); });
  const go = (v: View) => {
    // (A chat that belongs to a project is shown there, with the project's other chats.)
    const of = v.kind === "chat" && v.id ? pj.byChat.get(v.id) : undefined;
    if (of) return openProject(of.project, of.id);
    if (v.kind === "project") return openProject(v.id);
    if (v.kind === "chat" && (v.id !== chatId || v.id === null)) { setChatKey((k) => k + 1); setChatId(v.id); }
    setView(v);
  };
  const goRef = useRef(go);
  goRef.current = go;
  /** "New project": the folder is picked, and the project is made and shown. */
  const [pickingFolder, setPickingFolder] = useState<string[] | null>(null);
  const newProject = () => { api<CodeInfo>("/api/code").then((i) => setPickingFolder(i.recent || []), () => setPickingFolder([])); };
  const [projectNote, setProjectNote] = useState("");
  const makeProject = async (folder: string) => {
    setPickingFolder(null);
    try { const p = await post<{ id: string }>("/api/projects", { folder }); pj.refresh(); openProject(p.id); }
    catch (e) { setProjectNote(`The project couldn't be made: ${(e as Error).message}`); setTimeout(() => setProjectNote(""), 8000); }
  };
  const deleteProject = async (p: ProjectSummary) => {
    if (!confirm(`Remove the project "${p.name}"? Its chats stay, as ordinary chats, and the folder isn't touched.`)) return;
    await api(`/api/projects/${p.id}`, { method: "DELETE" }).catch(() => {});
    if (projectId === p.id) { setProjectId(""); if (view.kind === "project") setView({ kind: "chat", id: null }); }
    pj.refresh(); refreshChats();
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
  const toggleTerm = useCallback(() => setTermOpen((o) => { localStorage.setItem("term-open", o ? "0" : "1"); return !o; }), []);
  const foldTerm = () => { setTermOpen(false); localStorage.setItem("term-open", "0"); };
  /** A saved terminal from the sidebar: its session brought to the front, or started, in the drawer. */
  const openSavedTerm = (t: SavedTerm) => {
    setTermFocus((was) => ({ id: t.id, n: (was?.n || 0) + 1 }));
    if (!termOpen) { setTermOpen(true); localStorage.setItem("term-open", "1"); }
  };
  const removeSavedTerm = async (t: SavedTerm) => {
    if (!confirm(`Remove "${t.name}" from the sidebar? A session it started keeps running.`)) return;
    await api(`/api/term/saved/${t.id}`, { method: "DELETE" }).catch(() => {});
    setTermSaved((list) => list.filter((e) => e.id !== t.id));
    setTermSecrets((ids) => ids.filter((x) => x !== t.id));
  };
  // The kept terminals, their passwords' ids, and the running sessions, looked at now and then (the sidebar's dots,
  // and what a reload finds).
  useEffect(() => {
    const poll = () => {
      api<{ saved: SavedTerm[] }>("/api/term/saved").then((r) => setTermSaved(r.saved)).catch(() => {});
      api<{ sessions: TermInfo[] }>("/api/term").then((r) => setTermSessions(r.sessions)).catch(() => {});
      api<{ ids: string[] }>("/api/term/secrets").then((r) => setTermSecrets(r.ids)).catch(() => {});
    };
    poll();
    const t = setInterval(poll, 5000);
    return () => clearInterval(t);
  }, []);
  // The folder a new terminal starts in: the project's when one is shown, the open chat's when it works in a folder.
  const [chatFolder, setChatFolder] = useState("");
  useEffect(() => {
    if (view.kind !== "chat" || !chatId) { setChatFolder(""); return; }
    let on = true;
    api<{ code?: { folder: string } }>(`/api/chats/${chatId}`).then((c) => { if (on) setChatFolder(c.code?.folder || ""); }).catch(() => {});
    return () => { on = false; };
  }, [view.kind, chatId]);
  const termFolder = view.kind === "project" ? shownProject?.folder || "" : chatFolder;
  const liveTerms = useMemo(() => Object.fromEntries(termSessions.filter((s) => s.savedId && s.alive).map((s) => [s.savedId!, true])), [termSessions]);

  const refreshChats = useCallback(() => api<ChatSummary[]>("/api/chats").then(setChats).catch(() => {}), []);
  const noModels = useRef(true);
  const refreshModels = useCallback(() => api<ModelList>("/api/models").then((m) => { noModels.current = !m.models.length; setModels(m); }).catch(() => {}), []);
  /** Until when the apps are asked about every second: while one that the portal starts isn't answering yet. */
  const waitingForApps = useRef(Date.now() + 90_000);
  /** The addresses of the apps the portal starts itself (null: the settings aren't read yet). */
  const startable = useRef<string[] | null>(null);
  const refreshApps = useCallback(() => api<AppInfo[]>("/api/apps").then((list) => {
    // (All that should be up are: back to looking now and then.)
    if (startable.current && !list.some((a) => a.enabled && !a.running && startable.current!.includes(a.url))) waitingForApps.current = 0;
    setApps(list);
  }).catch(() => {}), []);

  useEffect(() => {
    api<SettingsView>("/api/settings").then(setSettings);
    refreshChats(); refreshModels(); refreshApps();
    // Whether an app is running shows in the sidebar: looked at again now and then, and every second while one that
    // starts with the portal isn't up yet (the first minutes after the page opens, or after Start).
    let last = Date.now();
    const timer = setInterval(() => { if (Date.now() - last >= (waitingForApps.current > Date.now() ? 1000 : 15000)) { last = Date.now(); refreshApps(); } }, 500);
    // No models yet (Ollama was still starting when the page opened, or the server was): looked for again until there are.
    const again = setInterval(() => { if (noModels.current) refreshModels(); }, 4000);
    return () => { clearInterval(timer); clearInterval(again); };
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
      unreadWas.current = total; setMailUnread(total);
      if (!more || localStorage.getItem("portal-mail-notify") !== "on" || typeof Notification === "undefined" || Notification.permission !== "granted") return;
      const newest = (await api<{ threads: { from: string; subject: string }[] }>(`/api/mail?${new URLSearchParams({ q: "in:inbox is:unread" })}`).catch(() => null))?.threads[0];
      const shown = new Notification(newest ? newest.from : "New mail", { body: newest ? newest.subject : `${total} unread`, tag: "portal-mail" });
      shown.onclick = () => { window.focus(); setMailOpened(true); setView({ kind: "mail" }); shown.close(); };
    };
    count();
    const timer = setInterval(count, 60_000);
    return () => clearInterval(timer);
  }, [hasMail]);

  const theme = settings?.theme;
  const sendTheme = useCallback((frame: HTMLIFrameElement | null | undefined) => {
    if (theme && frame?.contentWindow) frame.contentWindow.postMessage({ type: "portal-theme", css: appThemeCss(theme), scheme: theme.scheme }, "*");
  }, [theme]);
  // The theme reaches the page at once, and every embedded app as it changes.
  useEffect(() => { if (theme) { applyTheme(theme); Object.values(frameRefs.current).forEach(sendTheme); } }, [theme, sendTheme]);
  // What an app's page tells the portal: that it's up (it's sent the theme then, in case it changed since the page was
  // served), or that its own model settings were asked for, which are the portal's.
  const activity = useActivity(), { fromPage, pageGone } = activity;
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const app = String(e.data?.app || ""), frame = frameRefs.current[app];
      if (!frame || e.source !== frame.contentWindow) return;
      // What it's busy with, for the ring in the sidebar and the island (Activity.tsx).
      if (e.data?.type === "portal-activity") fromPage(app, e.data);
      if (e.data?.type === "portal-app-ready") { pageGone(app); setReady((r) => ({ ...r, [app]: framesNow.current[app]?.key ?? 0 })); sendTheme(frame); }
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
  const setModel = (id: string) => { setModelState(id); localStorage.setItem("portal-model", id); };

  // Theme changes show at once and are saved a moment later (dragging a colour sends many).
  const saveTimer = useRef(0);
  const setTheme = (next: Theme) => {
    setSettings((s) => (s ? { ...s, theme: next } : s));
    clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => { put("/api/settings", { theme: next }).catch(() => {}); }, 400);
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
      if (t && typeof t === "object" && ((typeof t.account === "string" && typeof t.id === "string") || (t.compose && typeof t.compose === "object"))) setMailTarget((was) => ({ ...t, n: (was?.n || 0) + 1 }));
      setMailOpened(true);
      return setView({ kind: "mail" });
    }
    const frame = frameRefs.current[id], now = frames[id], app = apps.find((a) => a.id === id);
    // One that isn't running and that the portal knows how to start is started, and shown as soon as it answers.
    if (app && !app.running && !restarting && settings?.apps.some((e) => e.url === app.url && e.start)) { setView({ kind: "app", id }); return void startShown(app); }
    if (target !== undefined && now && ready[id] === now.key && frame?.contentWindow) frame.contentWindow.postMessage({ type: "portal-open", target }, "*");
    else if (target !== undefined || !now) setFrames((f) => ({ ...f, [id]: { key: (f[id]?.key || 0) + 1, go: target === undefined ? "" : `#portal-open=${encodeURIComponent(JSON.stringify(target))}` } }));
    setView({ kind: "app", id });
  };
  /** Start from the bar above an app's page: an app that isn't running is started the way Settings → Apps says. */
  const startShown = async (a: AppInfo) => {
    setRestarting(a.id); setRestartNote("");
    waitingForApps.current = Date.now() + 30_000;
    try { await post("/api/apps/start", { url: a.url }); await refreshApps(); reload(a.id); }
    catch (e) { setRestartNote((e as Error).message.split("\n")[0]); }
    setRestarting("");
    setTimeout(() => setRestartNote(""), 8000);
  };
  const reload = (id: string) => { pageGone(id); refreshApps(); setFrames((f) => ({ ...f, [id]: { key: (f[id]?.key || 0) + 1, go: "" } })); };
  /** Restart from the bar above an app's page: the app is asked to restart itself, and its page is loaded afresh. */
  const [restarting, setRestarting] = useState("");
  const [restartNote, setRestartNote] = useState("");
  const restartApp = async (a: AppInfo) => {
    setRestarting(a.id); setRestartNote("");
    try { const r = await post<{ rebuilt: boolean }>("/api/apps/restart", { url: a.url }); setRestartNote(r.rebuilt ? "Built afresh and restarted." : "Restarted."); reload(a.id); }
    catch (e) { setRestartNote((e as Error).message); }
    setRestarting("");
    setTimeout(() => setRestartNote(""), 8000);
  };
  const toggleNarrow = () => setNarrow((n) => { localStorage.setItem("portal-side", n ? "wide" : "narrow"); return !n; });
  // The frame's commands (commands.ts; Ctrl+Shift+P lists them). A code view's own come first where it's shown: Ctrl+B
  // there folds its files, and elsewhere the left bar.
  useCommands(null, {
    "window.reload": () => location.reload(),
    "view.sidebar": toggleNarrow, "view.leftBar": toggleNarrow,
    "view.terminal": toggleTerm,
    "chat.new": () => go({ kind: "chat", id: null }),
    "settings.open": () => openSettings(),
    "settings.usage": () => openSettings({ place: "usage" }),
    "settings.keys": () => openSettings({ place: "keys" }),
    "settings.lsp": () => openSettings({ place: "lsp" }),
    "settings.editor": () => openSettings({ place: "editor" }),
  });

  if (!settings) return null;
  startable.current = settings.apps.filter((e) => e.enabled && e.start?.command).map((e) => e.url);
  const shownApp = view.kind === "app" ? apps.find((a) => a.id === view.id) : undefined;
  const old = shownApp && shownApp.running && frames[shownApp.id] && silent[shownApp.id] === frames[shownApp.id].key && ready[shownApp.id] !== frames[shownApp.id].key;
  // The picture behind the portal (Settings → Theme), the one for the scheme in use.
  const wp = settings.theme.wallpaper, wallUrl = (settings.theme.scheme === "dark" ? wp.dark : wp.light) || "";

  return (
    <Projects.Provider value={pj}>
    {wallUrl && <div className="wall" aria-hidden="true" style={{
      backgroundImage: `url("${wallUrl}")`,
      backgroundSize: wp.fit === "tile" ? "auto" : wp.fit,
      backgroundRepeat: wp.fit === "tile" ? "repeat" : "no-repeat",
      backgroundPosition: WALL_POS_CSS[wp.pos],
      ...(wp.blur ? { filter: `blur(${wp.blur}px)`, inset: "-40px" } : {}),
    }} />}
    <div className={`shell${narrow ? " narrow" : ""}`}>
      <Sidebar theme={settings.theme} view={view} settingsOpen={settingsAt?.place} onSettings={openSettings} chats={chats} apps={apps} narrow={narrow} onNarrow={toggleNarrow}
        onProjectChat={openProject} onNewProject={newProject} onDeleteProject={deleteProject}
        canBeProject={canBeProject} onMakeProject={async (chat) => {
          try { const p = await post<{ id: string }>("/api/projects", { fromChat: chat }); pj.refresh(); setCanBeProject(""); setChatKey((k) => k + 1); setChatId(null); openProject(p.id, chat); }
          catch (e) { setProjectNote(`It couldn't be made a project: ${(e as Error).message}`); setTimeout(() => setProjectNote(""), 8000); }
        }}
        onRenameProject={async (id, name) => { await api(`/api/projects/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }).catch(() => {}); pj.refresh(); }}
        onView={go} onOpenApp={openApp} badges={{ mail: mailUnread }} activity={activity.byApp} games={games} onGames={() => setGames((g) => !g)}
        onNewChat={() => go({ kind: "chat", id: null })}
        termOpen={termOpen} onTerm={toggleTerm} savedTerms={termSaved} liveTerms={liveTerms}
        onOpenSavedTerm={openSavedTerm} onNewSavedTerm={() => setSavedDlg({})} onEditSavedTerm={(t) => setSavedDlg({ entry: t })} onDeleteSavedTerm={removeSavedTerm}
        onRenameChat={async (id, title) => { await api(`/api/chats/${id}`, { method: "PATCH", body: JSON.stringify({ title }) }).catch(() => {}); refreshChats(); pj.refresh(); }}
        onDeleteChat={async (id) => {
          await api(`/api/chats/${id}`, { method: "DELETE" });
          if (chatId === id) { setChatKey((k) => k + 1); setChatId(null); if (view.kind === "chat") setView({ kind: "chat", id: null }); }
          refreshChats(); pj.refresh();
        }} />
      {games && <Games onClose={() => setGames(false)} />}
      <div className={`page${activity.list.some((x) => x.app !== (view.kind === "app" ? view.id : "")) ? " island-on" : ""}`}>
        <UpdateBar brand={settings.theme.brand} />
        <div className="islands">
          <ActivityIsland list={activity.list} apps={apps} hiddenApp={view.kind === "app" ? view.id : ""} onOpen={(id) => openApp(id)} />
          <ChatIsland chats={chats} />{/* a chat out of sight that finished, needs you or failed */}
        </div>
        <ChatView key={chatKey} hidden={view.kind !== "chat"} chatId={chatId} theme={settings.theme} models={models} model={activeModel} onModel={setModel} apps={apps}
          onChat={(id) => { setChatId(id); setView((v) => (v.kind === "chat" ? { kind: "chat", id } : v)); refreshChats(); }}
          onChanged={refreshChats} onOpenApp={openApp} onOpenSettings={() => openSettings()} run={chatId ? pj.runs[chatId] : undefined} onCanBeProject={(id) => setCanBeProject(id || "")}
          onProject={(id) => { const was = chatId; pj.refresh(); setCanBeProject(""); setChatKey((k) => k + 1); setChatId(null); openProject(id, was || undefined); }}
          onAppChanged={(id) => frameRefs.current[id]?.contentWindow?.postMessage({ type: "portal-refresh" }, "*")} />{/* the chat, kept behind other views */}
        {shownProject && <ProjectView key={shownProject.id} onChatsChanged={refreshChats} hidden={view.kind !== "project"} project={shownProject} theme={settings.theme} models={models} model={activeModel} apps={apps}
          show={projectShow} onOpenApp={openApp} onOpenSettings={() => openSettings()}
          onAppChanged={(id) => frameRefs.current[id]?.contentWindow?.postMessage({ type: "portal-refresh" }, "*")} />}
        {view.kind === "project" && !shownProject && <div className="empty frame-wait"><LoaderCircle className="spin" /> Opening the project…</div>}
        {pickingFolder && <FolderPicker recent={pickingFolder} onPick={makeProject} onClose={() => setPickingFolder(null)} />}
        {projectNote && <div className="toasts"><div className="toast warn"><TriangleAlert /><span>{projectNote}</span></div></div>}
        {mailOpened && hasMail && <MailView hidden={view.kind !== "mail"} target={mailTarget} models={models} model={activeModel} onModel={setModel} scheme={settings.theme.scheme} unread={mailUnread} onSettings={() => openSettings({ place: "accounts" })}
          chat={(side, key) => <ChatView key={`side-${key}`} hidden={false} chatId={null} theme={settings.theme} models={models} model={activeModel} onModel={setModel} apps={apps} side={side}
            onChat={refreshChats} onChanged={refreshChats} onOpenApp={openApp} onOpenSettings={() => openSettings()} onAppChanged={() => {}} />} />}
        {view.kind === "search" && <SearchView onOpen={(id) => go({ kind: "chat", id })} />}
        {settingsAt && <Settings at={settingsAt} settings={settings} models={models} apps={apps} onModels={refreshModels} onTheme={setTheme} onClose={() => setSettingsAt(null)}
          onRestarted={(id) => { refreshApps(); if (frames[id]) reload(id); }}
          onSaved={(s) => { setSettings((was) => (was ? { ...s, theme: was.theme } : s)); refreshModels(); refreshApps(); }} />}
        {shownApp && (
          <div className="frame-bar">
            <b>{shownApp.name}</b>
            <span className={`state ${shownApp.running ? "up" : "down"}`}>{shownApp.running ? `running${shownApp.version ? ` · ${shownApp.version}` : ""}` : "not running"}</span>
            {old && <span className="frame-warn"><TriangleAlert /> This page didn't say it knows it's inside {settings.theme.brand}, so it keeps its own look.</span>}
            <span className="fill" />
            {restartNote && <span className="muted">{restartNote}</span>}
            {!shownApp.running && settings.apps.some((e) => e.url === shownApp.url && e.start) && <button className="link-btn" disabled={!!restarting} title="Starts the app in the background (Settings → Apps says how)" onClick={() => startShown(shownApp)}><Play /> {restarting ? "Starting…" : "Start"}</button>}
            {shownApp.restart && shownApp.running && <button className="link-btn" disabled={!!restarting} title="The app ends and starts again, picking up any update" onClick={() => restartApp(shownApp)}><RotateCw className={restarting ? "spin" : ""} /> {restarting ? "Restarting…" : "Restart"}</button>}
            <button className="link-btn" onClick={() => reload(shownApp.id)}><RefreshCw /> Reload</button>
            <a className="link-btn" href={shownApp.url} target="_blank" rel="noreferrer"><ExternalLink /> Open on its own</a>
          </div>
        )}
        {shownApp && !frames[shownApp.id] && <div className="empty frame-wait">{restarting === shownApp.id ? <><LoaderCircle className="spin" /> Starting {shownApp.name}…</> : restartNote || `${shownApp.name} isn't running.`}</div>}
        {apps.filter((a) => frames[a.id] && a.frameUrl).map((a) => {
          const key = frames[a.id].key;
          return (
            <iframe key={`${a.id}-${key}`} className="frame" title={a.name} hidden={!(view.kind === "app" && view.id === a.id)}
              ref={(el) => { frameRefs.current[a.id] = el; }} src={a.frameUrl + frames[a.id].go}
              onLoad={(e) => { sendTheme(e.currentTarget); setTimeout(() => setSilent((s) => ({ ...s, [a.id]: key })), 6000); }} />
          );
        })}
      </div>
      <TermDrawer open={termOpen} onClose={foldTerm} folder={termFolder} focus={termFocus} secrets={termSecrets}
        onSave={(tab) => setSavedDlg({ entry: termSaved.find((e) => e.id === tab.savedId), tab })} />
      {savedDlg && <SavedDialog entry={savedDlg.entry} tab={savedDlg.tab} hasSecret={!!savedDlg.entry && termSecrets.includes(savedDlg.entry.id)}
        onSaved={setTermSaved} onSecrets={setTermSecrets} onClose={() => setSavedDlg(null)} />}
      <PictureViewer />
      <CommandPalette />
    </div>
    </Projects.Provider>
  );
}
