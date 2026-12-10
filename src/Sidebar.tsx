// The sidebar: a new chat, search, the projects with their chats, the chats that belong to no project, the apps, and
// settings and theme at the bottom. A chat is one line everywhere: what it's doing at the left (nothing when it's
// idle), its name, and when it was last used at the right, which gives way to its actions under the pointer.
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Ellipsis, Folder, FolderKanban, FolderOpen, Gamepad2, LayoutGrid, Menu, MessageSquare, Palette, Pencil, Plus, Search, Settings, Trash2 } from "lucide-react";
import type { Theme } from "../shared/theme";
import type { AppInfo, ChatSummary } from "../shared/types";
import type { View } from "./App";
import { AppIcon } from "./icons";
import { ActivityRing } from "./Activity";
import type { Activity } from "../shared/activity";
import type { ChatRun, ProjectSummary } from "../shared/projects";
import { helpersOf, RunMark, shortAgo } from "./projects/parts";
import { Projects } from "./projects/runs";

/** An app with a page to show: an added one that has one, or Mail (part of the portal) once a Gmail account is connected. */
const hasPage = (a: AppInfo) => a.enabled && (!!a.frameUrl || (a.id === "mail" && a.builtIn && a.running));
/** A project lists this many chats, the ones used last; the rest are behind "Show more". */
const MOST = 5;

interface Props {
  theme: Theme; view: View; chats: ChatSummary[]; apps: AppInfo[]; narrow: boolean;
  onNarrow: () => void; onView: (v: View) => void; onNewChat: () => void; onOpenApp: (id: string) => void;
  onDeleteChat: (id: string) => void; onRenameChat: (id: string, title: string) => void; games: boolean; onGames: () => void;
  /** The place the settings window is open at (none: closed), and opening it. */
  settingsOpen?: string; onSettings: (at?: { place: "local" | "theme" }) => void;
  /** A number to show beside an app (Mail's unread), by its id. */
  badges?: Record<string, number>;
  /** What each app is busy with: a ring in place of its dot. */
  activity?: Record<string, Activity>;
  /** Projects: the chat in front in the project that's shown; a project's chat to show, a new chat in one, a new
   *  project (the folder is asked for), and a project's new name or its end (its chats stay). */
  frontChat?: string; onProjectChat: (project: string, chat?: string) => void; onNewProjectChat: (project: string) => void; onNewProject: () => void;
  onRenameProject: (id: string, name: string) => void; onDeleteProject: (p: ProjectSummary) => void;
  /** The chat that's open works in a folder and isn't in a project: it can become one. */
  canBeProject?: string; onMakeProject?: (chatId: string) => void;
}

const stored = <T,>(key: string, or: T): T => { try { return JSON.parse(localStorage.getItem(key) || "null") ?? or; } catch { return or; } };

export function Sidebar({ theme, view, chats, apps, narrow, onNarrow, onView, onNewChat, onOpenApp, onDeleteChat, onRenameChat, games, onGames, badges, activity, settingsOpen, onSettings,
  frontChat, onProjectChat, onNewProjectChat, onNewProject, onRenameProject, onDeleteProject, canBeProject, onMakeProject }: Props) {
  const { projects, runs, byChat } = useContext(Projects);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [chatsOpen, setChatsOpen] = useState(true);
  const [appsOpen, setAppsOpen] = useState(true);
  /** The chat or project whose name is being typed. */
  const [naming, setNaming] = useState("");
  /** The projects folded shut; the ones showing all their chats; the chats whose helpers are shown. */
  const [shut, setShut] = useState<Record<string, boolean>>(() => stored("portal-pj-shut", {}));
  const [all, setAll] = useState<Record<string, boolean>>({});
  const [helpers, setHelpers] = useState<Record<string, boolean>>({});
  const fold = (id: string, to: boolean) => setShut((s) => { const next = { ...s, [id]: to }; localStorage.setItem("portal-pj-shut", JSON.stringify(next)); return next; });
  /** A project's menu ("…"): which project, and where on the page. */
  const [menu, setMenu] = useState<{ p: ProjectSummary; x: number; y: number } | null>(null);
  const menuEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => { if (!menuEl.current?.contains(e.target as Node)) setMenu(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setMenu(null); };
    document.addEventListener("pointerdown", away, true); document.addEventListener("keydown", esc, true);
    return () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", esc, true); };
  }, [menu]);

  // A chat that finished since it was last looked at has a dot, until it's opened. (What finished before this
  // browser first saw the list doesn't count.)
  const shownChat = view.kind === "project" ? frontChat || "" : view.kind === "chat" ? view.id || "" : "";
  const [seen, setSeen] = useState<Record<string, number>>(() => stored("portal-seen", {}));
  const since = useRef<number>(stored("portal-seen-from", 0) || (localStorage.setItem("portal-seen-from", String(Date.now())), Date.now()));
  const shownEnded = shownChat && runs[shownChat]?.state === "idle" ? runs[shownChat].since : 0;
  useEffect(() => {
    if (shownChat) setSeen((s) => { const next = { ...s, [shownChat]: Date.now() }; localStorage.setItem("portal-seen", JSON.stringify(next)); return next; });
  }, [shownChat, shownEnded]);
  const unread = (id: string, run?: ChatRun) => id !== shownChat && !!run && run.state === "idle" && run.since > Math.max(seen[id] || 0, since.current);

  const Chev = ({ open }: { open: boolean }) => (open ? <ChevronDown className="chev" /> : <ChevronRight className="chev" />);
  /** One chat, as a line. */
  const row = (c: { id: string; title: string; updatedAt: number }, o: { on: boolean; open: () => void; more?: ReactNode; inset?: boolean; acts?: ReactNode }) => (naming === c.id
    ? <input key={c.id} className="rename" autoFocus defaultValue={c.title} maxLength={80} onFocus={(e) => e.currentTarget.select()}
        onBlur={(e) => { const now = e.currentTarget.value.trim(); setNaming(""); if (now && now !== c.title) onRenameChat(c.id, now); }}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setNaming(""); }} />
    : (
      <div key={c.id} role="button" tabIndex={0} className={`nav row${o.on ? " on" : ""}${o.inset ? " inset" : ""}`} title={`${c.title || "New chat"}${runs[c.id]?.doing && runs[c.id].state !== "idle" ? `\n${runs[c.id].doing}` : ""}`}
        onClick={o.open} onDoubleClick={() => setNaming(c.id)} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter") o.open(); if (e.key === "F2") setNaming(c.id); }}>
        <RunMark run={runs[c.id]} unread={unread(c.id, runs[c.id])} />
        <span className="grow">{c.title || "New chat"}</span>
        {o.more}
        <span className="row-time">{shortAgo(c.updatedAt)}</span>
        <span className="row-acts">
          {o.acts}
          <button className="icon-btn" title="Rename (or double-click the name)" onClick={(e) => { e.stopPropagation(); setNaming(c.id); }}><Pencil /></button>
          <button className="icon-btn" title="Delete this chat" onClick={(e) => { e.stopPropagation(); if (confirm(`Delete "${c.title}"?`)) onDeleteChat(c.id); }}><Trash2 /></button>
        </span>
      </div>
    ));

  /** A project's chats: the ones the person started, newest first. The chats a chat started itself (its helpers)
   *  aren't lines of their own: the chat says how many it has, and a click on that shows them under it. */
  const chatsOf = (p: ProjectSummary): ReactNode => {
    const here = view.kind === "project" && view.id === p.id, { own, of } = helpersOf(p);
    const sorted = [...own].sort((a, b) => b.updatedAt - a.updatedAt);
    // (The chat in front is always in the list, also when it's not among the newest.)
    const top = all[p.id] ? sorted : sorted.filter((c, i) => i < MOST || (here && (c.id === frontChat || (of.get(c.id) || []).some((h) => h.id === frontChat))));
    return <>
      {top.map((c) => {
        const mine = of.get(c.id) || [], open = helpers[c.id] || (here && mine.some((h) => h.id === frontChat));
        const waits = mine.some((h) => runs[h.id]?.state === "waiting"), busy = mine.some((h) => runs[h.id]?.state === "working");
        return (
          <div key={c.id} className="row-group">
            {row(c, { on: here && frontChat === c.id, open: () => onProjectChat(p.id, c.id), more: mine.length > 0 && (
              <button type="button" className={`row-helpers${waits ? " waits" : busy ? " busy" : ""}`} aria-expanded={open} title={`${open ? "Hide" : "Show"} the chats this chat started to help it${waits ? " (one of them waits for you)" : busy ? " (at work)" : ""}`}
                onClick={(e) => { e.stopPropagation(); setHelpers((h) => ({ ...h, [c.id]: !open })); }}>{mine.length} {mine.length === 1 ? "helper" : "helpers"}</button>
            ) })}
            {open && mine.map((h) => row(h, { on: here && frontChat === h.id, open: () => onProjectChat(p.id, h.id), inset: true }))}
          </div>
        );
      })}
      {sorted.length > top.length && <button className="nav row quiet" onClick={() => setAll((a) => ({ ...a, [p.id]: true }))}><span className="row-mark" /><span className="grow">Show {sorted.length - top.length} more</span></button>}
      {!own.length && <button className="nav row quiet" onClick={() => onNewProjectChat(p.id)} title="Start the first chat of this project"><span className="row-mark" /><span className="grow">Start a chat…</span></button>}
    </>;
  };
  const plain = chats.filter((c) => !byChat.has(c.id));

  return (
    <nav className="side">
      <div className="side-top">
        <button className="icon-btn" onClick={onNarrow} title={narrow ? "Show the sidebar" : "Fold the sidebar"}><Menu /></button>
        <span className="brand">{theme.brand}</span>
      </div>
      <button className={`nav${view.kind === "chat" && !view.id ? " on" : ""}`} onClick={onNewChat} title="New chat"><Plus /><span className="grow">New chat</span></button>
      <button className={`nav${view.kind === "search" ? " on" : ""}`} onClick={() => onView({ kind: "search" })} title="Search"><Search /><span className="grow">Search</span></button>
      {narrow && <button className={`nav${view.kind === "project" ? " on" : ""}`} onClick={onNarrow} title="Projects (shows the sidebar)"><FolderKanban /></button>}
      <div className="side-scroll">
      <div role="button" tabIndex={0} className="nav group" onClick={() => setProjectsOpen((o) => !o)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) setProjectsOpen((o) => !o); }}
        title="Projects: a folder with several chats that can work in it at the same time">
        <FolderKanban /><span className="grow">Projects</span>
        <button className="icon-btn" title="New project: pick its folder. A project is a folder with several chats that can work at the same time." onClick={(e) => { e.stopPropagation(); onNewProject(); }}><Plus /></button>
        <Chev open={projectsOpen} />
      </div>
      {projectsOpen && (
        <div className="side-list projects">
          {projects.length === 0 && (
            <button className="nav row quiet pj-first" onClick={onNewProject} title="Pick the folder the project works in">
              <span className="grow"><b>New project…</b><small>A folder with several chats that can work at the same time.</small></span>
            </button>
          )}
          {projects.map((p) => {
            const here = view.kind === "project" && view.id === p.id, open = here || !shut[p.id];
            const waits = p.chats.some((c) => runs[c.id]?.state === "waiting"), busy = p.chats.some((c) => runs[c.id]?.state === "working");
            return naming === p.id
              ? <input key={p.id} className="rename" autoFocus defaultValue={p.name} maxLength={80} onFocus={(e) => e.currentTarget.select()}
                  onBlur={(e) => { const now = e.currentTarget.value.trim(); setNaming(""); if (now && now !== p.name) onRenameProject(p.id, now); }}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setNaming(""); }} />
              : (
                <div key={p.id} className="pj-side">
                  <div role="button" tabIndex={0} className={`nav pj-side-head${here ? " here" : ""}`} title={`${p.name}\n${p.folder}`}
                    onClick={() => { fold(p.id, false); onProjectChat(p.id); }}
                    onDoubleClick={() => setNaming(p.id)} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter") { fold(p.id, false); onProjectChat(p.id); } if (e.key === "F2") setNaming(p.id); }}>
                    {open ? <FolderOpen className="pj-folder" /> : <Folder className="pj-folder" />}
                    <span className="grow">{p.name}</span>
                    {!open && (waits || busy) && <RunMark run={{ chatId: "", state: waits ? "waiting" : "working", since: 0 }} />}
                    <span className="row-acts">
                      <button className="icon-btn" title="New chat in this project" onClick={(e) => { e.stopPropagation(); fold(p.id, false); onNewProjectChat(p.id); }}><Plus /></button>
                      <button className="icon-btn" title="Rename or remove this project" aria-haspopup="menu" onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); setMenu({ p, x: r.left, y: r.bottom + 4 }); }}><Ellipsis /></button>
                    </span>
                    {!here && <span role="button" className="pj-fold" title={open ? "Fold this project" : "Show its chats"} onClick={(e) => { e.stopPropagation(); fold(p.id, open); }}><Chev open={open} /></span>}
                  </div>
                  {open && chatsOf(p)}
                </div>
              );
          })}
        </div>
      )}
      <button className="nav group" onClick={() => setChatsOpen((o) => !o)} title="Chats that belong to no project"><MessageSquare /><span className="grow">Chats</span><Chev open={chatsOpen} /></button>
      {chatsOpen && (
        <div className="side-list chats">
          {plain.length === 0 && <span className="nav row quiet"><span className="row-mark" /><span className="grow">None yet</span></span>}
          {plain.map((c) => row(c, { on: view.kind === "chat" && view.id === c.id, open: () => onView({ kind: "chat", id: c.id }),
            acts: canBeProject === c.id && onMakeProject && <button className="icon-btn" title="Make this chat a project: its folder, with several chats that can work at the same time" onClick={(e) => { e.stopPropagation(); onMakeProject(c.id); }}><FolderKanban /></button> }))}
        </div>
      )}
      </div>
      <button className="nav group" onClick={() => setAppsOpen((o) => !o)} title="Apps"><LayoutGrid /><span className="grow">Apps</span><Chev open={appsOpen} /></button>
      {(appsOpen || narrow) && (
        <div className="side-list apps">
          {apps.filter(hasPage).map((a) => {
            return (
              <button key={a.id} className={`nav${(view.kind === "app" && view.id === a.id) || (view.kind === "mail" && a.id === "mail") ? " on" : ""}`} onClick={() => onOpenApp(a.id)} title={a.running ? `${a.name} is running` : `${a.name} isn't running`}>
                <AppIcon name={a.icon} /><span className="grow">{a.name}</span>{activity?.[a.id] ? <ActivityRing a={activity[a.id]} /> : (badges?.[a.id] || 0) > 0 ? <b className="count" title={`${badges![a.id]} unread`}>{badges![a.id]}</b> : <span className={`dot${a.running ? " up" : ""}`} />}
              </button>
            );
          })}
          {!apps.some(hasPage) &&<span className="nav"><span className="grow">None switched on</span></span>}
        </div>
      )}
      <span className="side-fill" />
      <button className={`nav${games ? " on" : ""}`} onClick={onGames} title="Games, to pass the time while an answer is made"><Gamepad2 /><span className="grow">Games</span></button>
      <button className={`nav${settingsOpen && settingsOpen !== "theme" ? " on" : ""}`} onClick={() => onSettings()} title="Settings"><Settings /><span className="grow">Settings</span></button>
      <button className={`nav${settingsOpen === "theme" ? " on" : ""}`} onClick={() => onSettings({ place: "theme" })} title="Theme (in the settings)"><Palette /><span className="grow">Theme</span></button>
      {menu && (
        <div ref={menuEl} className="menu pj-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          <button className="menu-item" role="menuitem" onClick={() => { setNaming(menu.p.id); setMenu(null); }}><Pencil /><span className="grow">Rename</span></button>
          <button className="menu-item" role="menuitem" title="Its chats stay, as ordinary chats; the folder isn't touched" onClick={() => { const p = menu.p; setMenu(null); onDeleteProject(p); }}><Trash2 /><span className="grow">Remove the project</span></button>
        </div>
      )}
    </nav>
  );
}
