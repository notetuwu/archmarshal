// The sidebar says where: a new chat, search, the projects (one line each: its name, and at the right whether one of
// its chats works or waits for you; what's in a project is on its own page), the chats that belong to no project,
// the apps, and settings and theme at the bottom. A chat is one line: what it's doing at the left (nothing when
// it's idle), its name, and when it was last used at the right, which gives way to its actions under the pointer.
import { askConfirm } from "./Ask";
import { useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderKanban,
  FolderOpen,
  Gamepad2,
  LayoutGrid,
  Menu,
  MessageSquare,
  Palette,
  Pencil,
  Plus,
  Search,
  Settings,
  Terminal,
  Trash2,
} from "lucide-react";
import type { Theme } from "../shared/theme";
import type { AppInfo, ChatSummary } from "../shared/types";
import type { SavedTerm } from "../shared/term";
import { SavedList } from "./term/Saved";
import type { View } from "./App";
import { AppIcon } from "./icons";
import { ActivityRing } from "./Activity";
import { Rebuild } from "./Rebuild";
import { Mark } from "./Mark";
import type { Activity } from "../shared/activity";
import type { ChatRun, ProjectSummary } from "../shared/projects";
import { RunMark, shortAgo } from "./projects/parts";
import { Projects } from "./projects/runs";
import { loopRun, useLoops } from "./loop/loop";

/** An app with a page to show: an added one that has one, or Mail (part of the portal) once a Gmail account is connected. */
const hasPage = (a: AppInfo) =>
  a.enabled && (!!a.frameUrl || (a.id === "mail" && a.builtIn && a.running) || (a.id === "drive" && a.builtIn));
/** A project lists this many chats, the ones used last; the rest are behind "Show more". */
const MOST = 5;

interface Props {
  theme: Theme;
  view: View;
  chats: ChatSummary[];
  apps: AppInfo[];
  narrow: boolean;
  onNarrow: () => void;
  onView: (v: View) => void;
  onNewChat: () => void;
  onOpenApp: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onRenameChat: (id: string, title: string) => void;
  games: boolean;
  onGames: () => void;
  /** The place the settings window is open at (none: closed), and opening it. */
  settingsOpen?: string;
  onSettings: (at?: { place: "local" | "theme" }) => void;
  /** A number to show beside an app (Mail's unread), by its id. */
  badges?: Record<string, number>;
  /** What each app is busy with: a ring in place of its dot. */
  activity?: Record<string, Activity>;
  /** Projects: one is opened, a new one is made (the folder is asked for), and a project's new name or its end (its
   *  chats stay). */
  onProjectChat: (project: string, chat?: string) => void;
  onNewProject: () => void;
  onRenameProject: (id: string, name: string) => void;
  onDeleteProject: (p: ProjectSummary) => void;
  /** The chat that's open works in a folder and isn't in a project: it can become one. */
  canBeProject?: string;
  onMakeProject?: (chatId: string) => void;
  /** The terminal drawer at the bottom: whether it's open and the toggle; the terminals kept here (opened with a
   *  click from any page), which of them have a session running, and keeping, changing or removing one. */
  termOpen: boolean;
  onTerm: () => void;
  savedTerms: SavedTerm[];
  liveTerms: Record<string, boolean>;
  onOpenSavedTerm: (t: SavedTerm) => void;
  onNewSavedTerm: () => void;
  onEditSavedTerm: (t: SavedTerm) => void;
  onDeleteSavedTerm: (t: SavedTerm) => void;
}

const stored = <T,>(key: string, or: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? or;
  } catch {
    return or;
  }
};

export function Sidebar({
  theme,
  view,
  chats,
  apps,
  narrow,
  onNarrow,
  onView,
  onNewChat,
  onOpenApp,
  onDeleteChat,
  onRenameChat,
  games,
  onGames,
  badges,
  activity,
  settingsOpen,
  onSettings,
  onProjectChat,
  onNewProject,
  onRenameProject,
  onDeleteProject,
  canBeProject,
  onMakeProject,
  termOpen,
  onTerm,
  savedTerms,
  liveTerms,
  onOpenSavedTerm,
  onNewSavedTerm,
  onEditSavedTerm,
  onDeleteSavedTerm,
}: Props) {
  const { t } = useTranslation("common");
  const { projects, runs, byChat } = useContext(Projects);
  // (A chat that keeps going counts as at work between its turns, and as waiting when it wants an OK.)
  const loops = useLoops(),
    stateOf = (id: string) => loopRun(id, runs[id], loops[id])?.state;
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [chatsOpen, setChatsOpen] = useState(true);
  const [appsOpen, setAppsOpen] = useState(true);
  const [termsOpen, setTermsOpen] = useState(true);
  /** The chat or project whose name is being typed. */
  const [naming, setNaming] = useState("");
  /** A project's menu ("…"): which project, and where on the page. */
  const [menu, setMenu] = useState<{ p: ProjectSummary; x: number; y: number } | null>(null);
  const menuEl = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: Event) => {
      if (!menuEl.current?.contains(e.target as Node)) setMenu(null);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", esc, true);
    };
  }, [menu]);

  // A chat that finished since it was last looked at has a dot, until it's opened. (What finished before this
  // browser first saw the list doesn't count.)
  const shownChat = view.kind === "chat" ? view.id || "" : "";
  const [seen, setSeen] = useState<Record<string, number>>(() => stored("portal-seen", {}));
  const since = useRef<number>(
    stored("portal-seen-from", 0) || (localStorage.setItem("portal-seen-from", String(Date.now())), Date.now()),
  );
  const shownEnded = shownChat && runs[shownChat]?.state === "idle" ? runs[shownChat].since : 0;
  useEffect(() => {
    if (shownChat)
      setSeen((s) => {
        const next = { ...s, [shownChat]: Date.now() };
        localStorage.setItem("portal-seen", JSON.stringify(next));
        return next;
      });
  }, [shownChat, shownEnded]);
  const unread = (id: string, run?: ChatRun) =>
    id !== shownChat && !!run && run.state === "idle" && run.since > Math.max(seen[id] || 0, since.current);

  const Chev = ({ open }: { open: boolean }) =>
    open ? <ChevronDown className="chev" /> : <ChevronRight className="chev" />;
  /** One chat, as a line. */
  const row = (
    c: { id: string; title: string; updatedAt: number },
    o: { on: boolean; open: () => void; more?: ReactNode; inset?: boolean; acts?: ReactNode },
  ) =>
    naming === c.id ? (
      <input
        key={c.id}
        className="rename"
        autoFocus
        defaultValue={c.title}
        maxLength={80}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={(e) => {
          const now = e.currentTarget.value.trim();
          setNaming("");
          if (now && now !== c.title) onRenameChat(c.id, now);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setNaming("");
        }}
      />
    ) : (
      <div
        key={c.id}
        role="button"
        tabIndex={0}
        className={`nav row${o.on ? " on" : ""}${o.inset ? " inset" : ""}`}
        title={`${c.title || t("sidebar.newChat")}${runs[c.id]?.doing && runs[c.id].state !== "idle" ? `\n${runs[c.id].doing}` : ""}`}
        onClick={o.open}
        onDoubleClick={() => setNaming(c.id)}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter") o.open();
          if (e.key === "F2") setNaming(c.id);
        }}
      >
        <RunMark run={runs[c.id]} unread={unread(c.id, runs[c.id])} />
        <span className="grow">{c.title || t("sidebar.newChat")}</span>
        {o.more}
        <span className="row-time">{shortAgo(c.updatedAt)}</span>
        <span className="row-acts">
          {o.acts}
          <button
            className="icon-btn"
            title={t("actions.rename")}
            onClick={(e) => {
              e.stopPropagation();
              setNaming(c.id);
            }}
          >
            <Pencil />
          </button>
          <button
            className="icon-btn"
            title={t("sidebar.deleteChatTip")}
            onClick={async (e) => {
              e.stopPropagation();
              if (
                await askConfirm({
                  ask: t("sidebar.deleteChatConfirm", { title: c.title }),
                  ok: t("actions.delete"),
                  danger: true,
                })
              )
                onDeleteChat(c.id);
            }}
          >
            <Trash2 />
          </button>
        </span>
      </div>
    );

  const plain = chats.filter((c) => !byChat.has(c.id));

  return (
    <nav className="side">
      <div className="side-top">
        <button
          className="icon-btn"
          onClick={onNarrow}
          title={narrow ? t("sidebar.expandTip") : t("sidebar.collapseTip")}
        >
          <Menu />
        </button>
        <span className="brand">
          <Mark /> {theme.brand}
        </span>
      </div>
      <button
        className={`nav${view.kind === "chat" && !view.id ? " on" : ""}`}
        onClick={onNewChat}
        title={t("sidebar.newChat")}
      >
        <Plus />
        <span className="grow">{t("sidebar.newChat")}</span>
      </button>
      <button
        className={`nav${view.kind === "search" ? " on" : ""}`}
        onClick={() => onView({ kind: "search" })}
        title={t("sidebar.search")}
      >
        <Search />
        <span className="grow">{t("sidebar.search")}</span>
      </button>
      {narrow && (
        <button
          className={`nav${view.kind === "project" ? " on" : ""}`}
          onClick={onNarrow}
          title={t("sidebar.projects")}
        >
          <FolderKanban />
        </button>
      )}
      <div className="side-scroll">
        <div
          role="button"
          tabIndex={0}
          className="nav group"
          onClick={() => setProjectsOpen((o) => !o)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.target === e.currentTarget) setProjectsOpen((o) => !o);
          }}
        >
          <FolderKanban />
          <span className="grow">{t("sidebar.projects")}</span>
          <button
            className="icon-btn"
            title={t("sidebar.newProjectTip")}
            onClick={(e) => {
              e.stopPropagation();
              onNewProject();
            }}
          >
            <Plus />
          </button>
          <Chev open={projectsOpen} />
        </div>
        {projectsOpen && (
          <div className="side-list projects">
            {projects.length === 0 && (
              <button className="nav row quiet pj-first" onClick={onNewProject}>
                <span className="grow">
                  <b>{t("sidebar.firstProject")}</b>
                  <small>{t("sidebar.firstProjectAbout")}</small>
                </span>
              </button>
            )}
            {projects.map((p) => {
              const here = view.kind === "project" && view.id === p.id;
              const state = p.chats.some((c) => stateOf(c.id) === "waiting")
                ? "waiting"
                : p.chats.some((c) => stateOf(c.id) === "working")
                  ? "working"
                  : p.chats.some((c) => stateOf(c.id) === "error")
                    ? "error"
                    : "idle";
              const says =
                state === "waiting"
                  ? t("sidebar.projectWaiting")
                  : state === "working"
                    ? t("sidebar.projectWorking")
                    : state === "error"
                      ? t("sidebar.projectError")
                      : "";
              return naming === p.id ? (
                <input
                  key={p.id}
                  className="rename"
                  autoFocus
                  defaultValue={p.name}
                  maxLength={80}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={(e) => {
                    const now = e.currentTarget.value.trim();
                    setNaming("");
                    if (now && now !== p.name) onRenameProject(p.id, now);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") setNaming("");
                  }}
                />
              ) : (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  className={`nav row pj-side-head${here ? " on" : ""}`}
                  title={`${p.name}${says ? `\n${says}` : ""}\n${p.folder}`}
                  onClick={() => onProjectChat(p.id)}
                  onDoubleClick={() => setNaming(p.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter") onProjectChat(p.id);
                    if (e.key === "F2") setNaming(p.id);
                  }}
                >
                  {here ? <FolderOpen className="pj-folder" /> : <Folder className="pj-folder" />}
                  <span className="grow">{p.name}</span>
                  <span className="row-time">
                    {state === "idle" ? (
                      <span title={t("sidebar.chatCount", { count: p.chats.length })}>{p.chats.length || ""}</span>
                    ) : (
                      <RunMark run={{ chatId: "", state, since: 0, doing: says }} />
                    )}
                  </span>
                  <span className="row-acts">
                    <button
                      className="icon-btn"
                      title={t("sidebar.projectMenuTip")}
                      aria-haspopup="menu"
                      onClick={(e) => {
                        e.stopPropagation();
                        const r = e.currentTarget.getBoundingClientRect();
                        setMenu({ p, x: r.left, y: r.bottom + 4 });
                      }}
                    >
                      <Ellipsis />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
        <button className="nav group" onClick={() => setChatsOpen((o) => !o)}>
          <MessageSquare />
          <span className="grow">{t("sidebar.chats")}</span>
          <Chev open={chatsOpen} />
        </button>
        {chatsOpen && (
          <div className="side-list chats">
            {plain.length === 0 && (
              <span className="nav row quiet">
                <span className="row-mark" />
                <span className="grow">{t("sidebar.noChats")}</span>
              </span>
            )}
            {plain.map((c) =>
              row(c, {
                on: view.kind === "chat" && view.id === c.id,
                open: () => onView({ kind: "chat", id: c.id }),
                acts: canBeProject === c.id && onMakeProject && (
                  <button
                    className="icon-btn"
                    title={t("sidebar.makeProjectTip")}
                    onClick={(e) => {
                      e.stopPropagation();
                      onMakeProject(c.id);
                    }}
                  >
                    <FolderKanban />
                  </button>
                ),
              }),
            )}
          </div>
        )}
        <button className="nav group" onClick={() => setTermsOpen((o) => !o)}>
          <Terminal />
          <span className="grow">{t("sidebar.terminals")}</span>
          <button
            className="icon-btn"
            title={t("sidebar.addTerminalTip")}
            onClick={(e) => {
              e.stopPropagation();
              onNewSavedTerm();
            }}
          >
            <Plus />
          </button>
          <Chev open={termsOpen} />
        </button>
        {termsOpen && (
          <SavedList
            saved={savedTerms}
            live={liveTerms}
            onOpen={onOpenSavedTerm}
            onEdit={onEditSavedTerm}
            onDelete={onDeleteSavedTerm}
          />
        )}
      </div>
      <button className="nav group" onClick={() => setAppsOpen((o) => !o)} title={t("sidebar.apps")}>
        <LayoutGrid />
        <span className="grow">{t("sidebar.apps")}</span>
        <Chev open={appsOpen} />
      </button>
      {(appsOpen || narrow) && (
        <div className="side-list apps">
          {apps.filter(hasPage).map((a) => {
            return (
              <button
                key={a.id}
                className={`nav${(view.kind === "app" && view.id === a.id) || (view.kind === "mail" && a.id === "mail") || (view.kind === "drive" && a.id === "drive") ? " on" : ""}`}
                onClick={() => onOpenApp(a.id)}
                title={t(a.running ? "sidebar.appRunning" : "sidebar.appNotRunning", { name: a.name })}
              >
                <AppIcon name={a.icon} />
                <span className="grow">{a.name}</span>
                {activity?.[a.id] ? (
                  <ActivityRing a={activity[a.id]} />
                ) : (badges?.[a.id] || 0) > 0 ? (
                  <b className="count" title={t("sidebar.unread", { count: badges![a.id] })}>
                    {badges![a.id]}
                  </b>
                ) : (
                  <span className={`dot${a.running ? " up" : ""}`} />
                )}
              </button>
            );
          })}
          {!apps.some(hasPage) && (
            <span className="nav">
              <span className="grow">{t("sidebar.noApps")}</span>
            </span>
          )}
        </div>
      )}
      <span className="side-fill" />
      <Rebuild />
      <button className={`nav${termOpen ? " on" : ""}`} onClick={onTerm} title={t("sidebar.terminalTip")}>
        <Terminal />
        <span className="grow">{t("sidebar.terminal")}</span>
      </button>
      <button className={`nav${games ? " on" : ""}`} onClick={onGames} title={t("sidebar.games")}>
        <Gamepad2 />
        <span className="grow">{t("sidebar.games")}</span>
      </button>
      <button
        className={`nav${settingsOpen && settingsOpen !== "theme" ? " on" : ""}`}
        onClick={() => onSettings()}
        title={t("sidebar.settings")}
      >
        <Settings />
        <span className="grow">{t("sidebar.settings")}</span>
      </button>
      <button
        className={`nav${settingsOpen === "theme" ? " on" : ""}`}
        onClick={() => onSettings({ place: "theme" })}
        title={t("sidebar.theme")}
      >
        <Palette />
        <span className="grow">{t("sidebar.theme")}</span>
      </button>
      {menu && (
        <div ref={menuEl} className="menu pj-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          <button
            className="menu-item"
            role="menuitem"
            onClick={() => {
              setNaming(menu.p.id);
              setMenu(null);
            }}
          >
            <Pencil />
            <span className="grow">{t("actions.rename")}</span>
          </button>
          <button
            className="menu-item"
            role="menuitem"
            title={t("sidebar.removeProjectTip")}
            onClick={() => {
              const p = menu.p;
              setMenu(null);
              onDeleteProject(p);
            }}
          >
            <Trash2 />
            <span className="grow">{t("sidebar.removeProject")}</span>
          </button>
        </div>
      )}
    </nav>
  );
}
