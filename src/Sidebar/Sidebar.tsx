// The sidebar says where: a new chat, search, the projects (one line each: its name, and at the right whether one of
// its chats works or waits for you; what's in a project is on its own page), the chats that belong to no project,
// the apps, and settings and theme at the bottom. A chat is one line: what it's doing at the left (nothing when
// it's idle), its name, and when it was last used at the right, which gives way to its actions under the pointer.
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderKanban, LayoutGrid, Menu, Plus, Search, Terminal } from "lucide-react";
import type { ProjectSummary } from "../../shared/projects";
import { loopRun, useLoops } from "../loop/loop";
import { Mark } from "../Mark";
import { Projects } from "../projects/runs";
import { SavedList } from "../term/Saved";
import { AppsList } from "./AppsList";
import { ChatsSection } from "./ChatsSection";
import { Chev } from "./parts";
import { ProjectMenu } from "./ProjectMenu";
import { ProjectsSection } from "./ProjectsSection";
import type { Props } from "./props";
import { SideFoot } from "./SideFoot";
import { useSeen } from "./useSeen";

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
  const { runs, byChat } = useContext(Projects);
  // (A chat that keeps going counts as at work between its turns, and as waiting when it wants an OK.)
  const loops = useLoops(),
    stateOf = (id: string) => loopRun(id, runs[id], loops[id])?.state;
  const [appsOpen, setAppsOpen] = useState(true);
  const [termsOpen, setTermsOpen] = useState(true);
  /** The chat or project whose name is being typed. */
  const [naming, setNaming] = useState("");
  /** A project's menu ("…"): which project, and where on the page. */
  const [menu, setMenu] = useState<{ p: ProjectSummary; x: number; y: number } | null>(null);
  const unread = useSeen(view.kind === "chat" ? view.id || "" : "", runs);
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
        <ProjectsSection
          view={view}
          stateOf={stateOf}
          naming={naming}
          setNaming={setNaming}
          onNewProject={onNewProject}
          onRenameProject={onRenameProject}
          onProjectChat={onProjectChat}
          onMenu={setMenu}
        />
        <ChatsSection
          chats={plain}
          view={view}
          onView={onView}
          unread={unread}
          naming={naming}
          setNaming={setNaming}
          onRenameChat={onRenameChat}
          onDeleteChat={onDeleteChat}
          canBeProject={canBeProject}
          onMakeProject={onMakeProject}
        />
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
        <AppsList apps={apps} view={view} onOpenApp={onOpenApp} badges={badges} activity={activity} />
      )}
      <SideFoot
        termOpen={termOpen}
        onTerm={onTerm}
        games={games}
        onGames={onGames}
        settingsOpen={settingsOpen}
        onSettings={onSettings}
      />
      {menu && <ProjectMenu menu={menu} setMenu={setMenu} setNaming={setNaming} onDeleteProject={onDeleteProject} />}
    </nav>
  );
}
