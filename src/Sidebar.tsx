// The sidebar: a new chat, search, the projects (each with its chats and what they're doing), the chats so far, the
// apps, and settings and theme at the bottom.
import { useContext, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, FolderKanban, Gamepad2, GitBranch, LayoutGrid, Menu, MessageSquare, Palette, Pencil, Plus, Search, Settings, Trash2 } from "lucide-react";
import type { Theme } from "../shared/theme";
import type { AppInfo, ChatSummary } from "../shared/types";
import type { View } from "./App";
import { AppIcon } from "./icons";
import { ActivityRing } from "./Activity";
import type { Activity } from "../shared/activity";
import type { ProjectSummary } from "../shared/projects";
import { RunDot } from "./projects/ProjectView";
import { chatColor, Projects } from "./projects/runs";

/** An app with a page to show: an added one that has one, or Mail (part of the portal) once a Gmail account is connected. */
const hasPage = (a: AppInfo) => a.enabled && (!!a.frameUrl || (a.id === "mail" && a.builtIn && a.running));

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
}

export function Sidebar({ theme, view, chats, apps, narrow, onNarrow, onView, onNewChat, onOpenApp, onDeleteChat, onRenameChat, games, onGames, badges, activity, settingsOpen, onSettings,
  frontChat, onProjectChat, onNewProjectChat, onNewProject, onRenameProject, onDeleteProject }: Props) {
  const { projects, runs, byChat } = useContext(Projects);
  const [projectsOpen, setProjectsOpen] = useState(true);
  /** The projects folded shut (they start open). */
  const [shut, setShut] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem("portal-pj-shut") || "{}"); } catch { return {}; } });
  const fold = (id: string, to: boolean) => setShut((s) => { const next = { ...s, [id]: to }; localStorage.setItem("portal-pj-shut", JSON.stringify(next)); return next; });
  /** A project's chats, each under the chat that started it. */
  const chatsOf = (p: ProjectSummary): ReactNode => {
    const ids = new Set(p.chats.map((c) => c.id)), shown = view.kind === "project" && view.id === p.id;
    const under = (parent: string, depth: number): ReactNode => p.chats.filter((c) => (parent ? c.startedBy === parent : !c.startedBy || !ids.has(c.startedBy))).map((c) => (
      <div key={c.id} className="pj-side-in">
        <div role="button" tabIndex={0} className={`nav pj-side-chat${shown && frontChat === c.id ? " on" : ""}`} style={{ paddingLeft: 9 + Math.min(depth, 3) * 14 }}
          title={`${c.title}${c.place.kind === "worktree" && !c.place.ended ? ` · in its own copy (${c.place.branch || "a branch"})` : ""}${depth ? " · started by another chat" : ""}`}
          onClick={() => onProjectChat(p.id, c.id)} onKeyDown={(e) => { if (e.key === "Enter") onProjectChat(p.id, c.id); }}>
          <i className="pj-color" style={{ background: chatColor(c.color) }} />
          <span className="grow">{c.title || "New chat"}</span>
          {c.place.kind === "worktree" && !c.place.ended && <GitBranch className="pj-own" />}
          <RunDot run={runs[c.id]} />
        </div>
        {depth < 6 && under(c.id, depth + 1)}
      </div>
    ));
    return under("", 0);
  };
  const [chatsOpen, setChatsOpen] = useState(true);
  const [appsOpen, setAppsOpen] = useState(true);
  /** The chat whose name is being typed. */
  const [naming, setNaming] = useState("");
  const Chev = ({ open }: { open: boolean }) => (open ? <ChevronDown className="chev" /> : <ChevronRight className="chev" />);
  const rename = (id: string, was: string, now: string) => { setNaming(""); if (now.trim() && now.trim() !== was) onRenameChat(id, now.trim()); };
  return (
    <nav className="side">
      <div className="side-top">
        <button className="icon-btn" onClick={onNarrow} title={narrow ? "Show the sidebar" : "Fold the sidebar"}><Menu /></button>
        <span className="brand">{theme.brand}</span>
      </div>
      <button className={`nav${view.kind === "chat" && !view.id ? " on" : ""}`} onClick={onNewChat} title="New chat"><Plus /><span className="grow">New chat</span></button>
      <button className={`nav${view.kind === "search" ? " on" : ""}`} onClick={() => onView({ kind: "search" })} title="Search"><Search /><span className="grow">Search</span></button>
      <div role="button" tabIndex={0} className="nav group" onClick={() => setProjectsOpen((o) => !o)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) setProjectsOpen((o) => !o); }} title="Projects: a folder with several chats that work in it at the same time">
        <FolderKanban /><span className="grow">Projects</span>
        <button className="icon-btn" title="New project: pick the folder it works in" onClick={(e) => { e.stopPropagation(); onNewProject(); }}><Plus /></button>
        <Chev open={projectsOpen} />
      </div>
      {projectsOpen && (
        <div className="side-list projects">
          {projects.length === 0 && <button className="nav" onClick={onNewProject} title="A project is a folder with several chats that can work in it at the same time"><span className="grow">New project…</span></button>}
          {projects.map((p) => {
            const busy = p.chats.filter((c) => runs[c.id]?.state === "working").length, waits = p.chats.some((c) => runs[c.id]?.state === "waiting"), open = !shut[p.id];
            return naming === p.id
              ? <input key={p.id} className="rename" autoFocus defaultValue={p.name} maxLength={80} onFocus={(e) => e.currentTarget.select()}
                  onBlur={(e) => { const now = e.currentTarget.value.trim(); setNaming(""); if (now && now !== p.name) onRenameProject(p.id, now); }}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setNaming(""); }} />
              : (
                <div key={p.id} className="pj-side">
                  <div role="button" tabIndex={0} className={`nav pj-side-head${view.kind === "project" && view.id === p.id ? " here" : ""}`} title={`${p.name}\n${p.folder}`}
                    onClick={() => { if (open && view.kind === "project" && view.id === p.id) fold(p.id, true); else { fold(p.id, false); onProjectChat(p.id); } }}
                    onDoubleClick={() => setNaming(p.id)} onKeyDown={(e) => { if (e.target !== e.currentTarget) return; if (e.key === "Enter") { fold(p.id, false); onProjectChat(p.id); } if (e.key === "F2") setNaming(p.id); }}>
                    <Chev open={open} />
                    <span className="grow">{p.name}</span>
                    {!open && (waits ? <RunDot run={{ chatId: "", state: "waiting", since: 0 }} /> : busy > 0 && <RunDot run={{ chatId: "", state: "working", since: 0 }} />)}
                    <button className="icon-btn" title="New chat in this project" onClick={(e) => { e.stopPropagation(); fold(p.id, false); onNewProjectChat(p.id); }}><Plus /></button>
                    <button className="icon-btn" title="Rename (or double-click the name)" onClick={(e) => { e.stopPropagation(); setNaming(p.id); }}><Pencil /></button>
                    <button className="icon-btn" title="Remove the project (its chats stay, as ordinary chats; the folder isn't touched)" onClick={(e) => { e.stopPropagation(); onDeleteProject(p); }}><Trash2 /></button>
                  </div>
                  {open && (p.chats.length ? chatsOf(p) : <button className="nav pj-side-chat" onClick={() => onNewProjectChat(p.id)}><span className="grow">New chat…</span></button>)}
                </div>
              );
          })}
        </div>
      )}
      <button className="nav group" onClick={() => setChatsOpen((o) => !o)} title="Chats"><MessageSquare /><span className="grow">Chats</span><Chev open={chatsOpen} /></button>
      {chatsOpen && (
        <div className="side-list chats">
          {chats.length === 0 && <span className="nav"><span className="grow">None yet</span></span>}
          {chats.filter((c) => !byChat.has(c.id)).map((c) => (naming === c.id
            ? <input key={c.id} className="rename" autoFocus defaultValue={c.title} maxLength={80} onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => rename(c.id, c.title, e.currentTarget.value)}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setNaming(""); }} />
            : (
              <div key={c.id} role="button" tabIndex={0} className={`nav${view.kind === "chat" && view.id === c.id ? " on" : ""}`} title={c.title}
                onClick={() => onView({ kind: "chat", id: c.id })} onDoubleClick={() => setNaming(c.id)} onKeyDown={(e) => { if (e.key === "Enter") onView({ kind: "chat", id: c.id }); if (e.key === "F2") setNaming(c.id); }}>
                <span className="grow">{c.title}</span>
                <RunDot run={runs[c.id]} />
                <button className="icon-btn" title="Rename (or double-click the name)" onClick={(e) => { e.stopPropagation(); setNaming(c.id); }}><Pencil /></button>
                <button className="icon-btn" title="Delete this chat" onClick={(e) => { e.stopPropagation(); if (confirm(`Delete "${c.title}"?`)) onDeleteChat(c.id); }}><Trash2 /></button>
              </div>
            )))}
        </div>
      )}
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
    </nav>
  );
}
