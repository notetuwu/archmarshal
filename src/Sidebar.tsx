// The sidebar: a new chat, search, the chats so far, the apps, and settings and theme at the bottom.
import { useState } from "react";
import { ChevronDown, ChevronRight, Gamepad2, LayoutGrid, Menu, MessageSquare, Palette, Pencil, Plus, Search, Settings, Trash2 } from "lucide-react";
import type { Theme } from "../shared/theme";
import type { AppInfo, ChatSummary } from "../shared/types";
import type { View } from "./App";
import { AppIcon } from "./icons";
import { ActivityRing } from "./Activity";
import type { Activity } from "../shared/activity";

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
}

export function Sidebar({ theme, view, chats, apps, narrow, onNarrow, onView, onNewChat, onOpenApp, onDeleteChat, onRenameChat, games, onGames, badges, activity, settingsOpen, onSettings }: Props) {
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
      <button className="nav group" onClick={() => setChatsOpen((o) => !o)} title="Chats"><MessageSquare /><span className="grow">Chats</span><Chev open={chatsOpen} /></button>
      {chatsOpen && (
        <div className="side-list chats">
          {chats.length === 0 && <span className="nav"><span className="grow">None yet</span></span>}
          {chats.map((c) => (naming === c.id
            ? <input key={c.id} className="rename" autoFocus defaultValue={c.title} maxLength={80} onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => rename(c.id, c.title, e.currentTarget.value)}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setNaming(""); }} />
            : (
              <div key={c.id} role="button" tabIndex={0} className={`nav${view.kind === "chat" && view.id === c.id ? " on" : ""}`} title={c.title}
                onClick={() => onView({ kind: "chat", id: c.id })} onDoubleClick={() => setNaming(c.id)} onKeyDown={(e) => { if (e.key === "Enter") onView({ kind: "chat", id: c.id }); if (e.key === "F2") setNaming(c.id); }}>
                <span className="grow">{c.title}</span>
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
