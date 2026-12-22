// The sidebar says where: a new chat, search, the projects (one line each: its name, and at the right whether one of
// its chats works or waits for you; what's in a project is on its own page) and the chats that belong to no project,
// which scroll as one; under them, always in sight, the kept terminals and the apps; settings and theme at the bottom. A chat is one line: what it's doing at the left (nothing when
// it's idle), its name, and when it was last used at the right, which gives way to its actions under the pointer.
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderKanban, LayoutGrid, Menu, Plus, Search, ToggleRight } from "lucide-react";
import type { ProjectSummary } from "../../shared/projects";
import type { SidePart } from "../../shared/types";
import { openMenu } from "../ContextMenu";
import { loopRun, useLoops } from "../loop/loop";
import { Mark } from "../Mark";
import { Projects } from "../projects/runs";
import { AppsList } from "./AppsList";
import { ChatsSection } from "./ChatsSection";
import { Group } from "./Group";
import { ProjectMenu } from "./ProjectMenu";
import { ProjectsSection } from "./ProjectsSection";
import type { Props } from "./props";
import { SideFoot } from "./SideFoot";
import { TermsSection } from "./TermsSection";
import { ownWindow } from "../App/TopBar/host";
import { SIDE_PARTS, shows } from "../side";
import { useSeen } from "./useSeen";

export function Sidebar({
  theme,
  side,
  onUpdateApp,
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
  onNearProject,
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
  const loops = useLoops();
  const stateOf = (id: string) => loopRun(id, runs[id], loops[id])?.state;
  // Settings → Features: the parts that show. With nothing but the apps, they're the bar, without a heading.
  const has = (p: SidePart) => shows(side, p);
  const onlyApps = SIDE_PARTS.every((p) => p === "apps" || p === "games" || !has(p));
  // The chat or project whose name is being typed.
  const [naming, setNaming] = useState("");
  /** A project's menu ("…"): which project, and where on the page. */
  const [menu, setMenu] = useState<{ p: ProjectSummary; x: number; y: number } | null>(null);
  const unread = useSeen(view.kind === "chat" ? view.id || "" : "", runs);
  const plain = chats.filter((c) => !byChat.has(c.id));
  const appsList = (
    <AppsList
      apps={apps}
      view={view}
      onOpenApp={onOpenApp}
      onAppSettings={() => onSettings({ place: "apps" })}
      onUpdate={onUpdateApp}
      flat={onlyApps}
      badges={badges}
      activity={activity}
    />
  );
  return (
    <nav
      className="side"
      onContextMenu={(e) => {
        if ((e.target as Element).closest("button, input, .side-list")) return;
        openMenu(e, [
          { icon: ToggleRight, label: t("contextMenu.sideParts"), run: () => onSettings({ place: "parts" }) },
        ]);
      }}
    >
      {!ownWindow && (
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
      )}
      {has("newChat") && (
        <button
          className={`nav${view.kind === "chat" && !view.id ? " on" : ""}`}
          onClick={onNewChat}
          title={t("sidebar.newChat")}
        >
          <Plus />
          <span className="grow">{t("sidebar.newChat")}</span>
        </button>
      )}
      {has("search") && (
        <button
          className={`nav${view.kind === "search" ? " on" : ""}`}
          onClick={() => onView({ kind: "search" })}
          title={t("sidebar.search")}
        >
          <Search />
          <span className="grow">{t("sidebar.search")}</span>
        </button>
      )}
      {narrow && has("projects") && (
        <button
          className={`nav${view.kind === "project" ? " on" : ""}`}
          onClick={onNarrow}
          title={t("sidebar.projects")}
        >
          <FolderKanban />
        </button>
      )}
      <div className="side-scroll">
        {has("projects") && (
          <ProjectsSection
            view={view}
            stateOf={stateOf}
            naming={naming}
            setNaming={setNaming}
            onNewProject={onNewProject}
            onRenameProject={onRenameProject}
            onProjectChat={onProjectChat}
            onNearProject={onNearProject}
            onMenu={setMenu}
          />
        )}
        {has("chats") && (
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
        )}
      </div>
      {has("terminals") && (
        <TermsSection
          saved={savedTerms}
          live={liveTerms}
          onNew={onNewSavedTerm}
          onOpen={onOpenSavedTerm}
          onEdit={onEditSavedTerm}
          onDelete={onDeleteSavedTerm}
        />
      )}
      {has("apps") &&
        (onlyApps ? (
          appsList
        ) : (
          <Group id="apps" icon={LayoutGrid} name={t("sidebar.apps")} narrow={narrow}>
            {appsList}
          </Group>
        ))}
      <SideFoot
        termOpen={termOpen}
        onTerm={onTerm}
        games={games}
        onGames={onGames}
        settingsOpen={settingsOpen}
        onSettings={onSettings}
        withTerminal={has("terminals")}
        withGames={has("games")}
      />
      {menu && <ProjectMenu {...{ menu, setMenu, setNaming, onProjectChat, onDeleteProject }} />}
    </nav>
  );
}
