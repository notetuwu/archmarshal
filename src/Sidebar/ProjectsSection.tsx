// The left bar's projects: their heading (with a new project), and one line each, or the way to make the first one.
import { useContext, useState } from "react";
import { useTranslation } from "react-i18next";
import { FolderKanban, Plus } from "lucide-react";
import type { ChatRun, ProjectSummary } from "../../shared/projects";
import type { View } from "../App";
import { Projects } from "../projects/runs";
import { Chev } from "./parts";
import { ProjectRow } from "./ProjectRow";

interface Props {
  view: View;
  stateOf: (chatId: string) => ChatRun["state"] | undefined;
  naming: string;
  setNaming: (id: string) => void;
  onNewProject: () => void;
  onRenameProject: (id: string, name: string) => void;
  onProjectChat: (project: string) => void;
  onMenu: (m: { p: ProjectSummary; x: number; y: number }) => void;
}

export function ProjectsSection(props: Props) {
  const { view, stateOf, naming, setNaming, onNewProject, onRenameProject, onProjectChat, onMenu } = props;
  const { t } = useTranslation("common");
  const { projects } = useContext(Projects);
  const [projectsOpen, setProjectsOpen] = useState(true);
  return (
    <>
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
          {projects.map((p) => (
            <ProjectRow
              key={p.id}
              p={p}
              here={view.kind === "project" && view.id === p.id}
              stateOf={stateOf}
              naming={naming}
              setNaming={setNaming}
              onRenameProject={onRenameProject}
              onProjectChat={onProjectChat}
              onMenu={onMenu}
            />
          ))}
        </div>
      )}
    </>
  );
}
