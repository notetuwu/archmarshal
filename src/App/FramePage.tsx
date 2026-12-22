// The page beside the left bar: the islands, the chats, the projects, Mail, Drive, search, Settings and the apps'
// pages; what isn't in front stays loaded behind, hidden.
import { Suspense } from "react";
import { useTranslation } from "react-i18next";
import { LoaderCircle, TriangleAlert } from "lucide-react";
import type { SettingsView } from "../../shared/types";
import { ActivityIsland } from "../ActivityIsland";
import { ChatIsland } from "../ChatIsland";
import "../ChatIsland/island.css";
import "../ChatIsland/chat-island.css";
import { UpdateBar } from "../UpdateBar";
import { FolderPicker } from "../code/FolderPicker";
import { ChatView, DriveView, ProjectView, SearchView } from "./views";
import { chatProps, MainChat } from "./chats";
import { MailPane } from "./MailPane";
import { SettingsDialog } from "./SettingsDialog";
import { StartWait } from "./StartWait";
import { AppFrameBar } from "./AppFrameBar";
import { AppFrames } from "./AppFrames";
import type { Frame } from "./useFrame";

export function FramePage({ f, settings }: { f: Frame; settings: SettingsView }) {
  const { t } = useTranslation("common");
  const { view, apps, chat, projects, frames, mail, start } = f;
  const { pj, projectId, shownProject } = projects;
  const { activity } = frames;
  const shownApp = view.kind === "app" ? apps.find((a) => a.id === view.id) : undefined;
  const openingProject = (
    <div className="empty frame-wait">
      <LoaderCircle className="spin" /> {t("app.openingProject")}
    </div>
  );
  return (
    <div
      className={`page${activity.list.some((x) => x.app !== (view.kind === "app" ? view.id : "")) ? " island-on" : ""}`}
    >
      <UpdateBar brand={settings.theme.brand} />
      <div className="islands">
        <ActivityIsland
          list={activity.list}
          apps={apps}
          hiddenApp={view.kind === "app" ? view.id : ""}
          onOpen={(id) => frames.openApp(id)}
        />
        <ChatIsland chats={f.chats} />
        {/* a chat out of sight that finished, needs you or failed */}
      </div>
      <StartWait waiting={start.waiting} startNote={start.startNote} apps={apps} />
      {f.ai && chat.parked && (
        <ChatView
          key={chat.parked.key}
          hidden
          chatId={chat.parked.id}
          {...chatProps(f, settings)}
          onChat={() => f.refreshChats()}
          onChanged={f.refreshChats}
          run={pj.runs[chat.parked.id]}
          onAppChanged={frames.appChanged}
        />
      )}
      {/* the chat talked with, out of sight */}
      {f.ai && <MainChat f={f} settings={settings} hidden={view.kind !== "chat" || !!start.waiting} />}
      {/* the chat, kept behind other views */}
      {/* (Always in one order: a page that changed places would lose where it was scrolled to.) */}
      {[...pj.projects.filter((p) => projects.behind.includes(p.id) && p.id !== projectId), shownProject]
        .sort((a, b) => ((a?.id || "") < (b?.id || "") ? -1 : 1))
        .map(
          (p) =>
            p &&
            f.ai && (
              <Suspense key={p.id} fallback={view.kind === "project" && p === shownProject ? openingProject : null}>
                <ProjectView
                  onChatsChanged={f.refreshChats}
                  hidden={view.kind !== "project" || p !== shownProject}
                  project={p}
                  theme={settings.theme}
                  models={f.models}
                  model={f.startModel}
                  apps={apps}
                  show={p === shownProject ? projects.projectShow : null}
                  onOpenApp={frames.openApp}
                  onOpenSettings={(at) => f.openSettings(at?.place ? at : undefined)}
                  onAppChanged={frames.appChanged}
                />
              </Suspense>
            ),
        )}
      {view.kind === "project" && !shownProject && openingProject}
      {projects.pickingFolder && (
        <FolderPicker
          recent={projects.pickingFolder}
          onPick={projects.makeProject}
          onClose={() => projects.setPickingFolder(null)}
        />
      )}
      {projects.projectNote && (
        <div className="toasts">
          <div className="toast warn">
            <TriangleAlert />
            <span>{projects.projectNote}</span>
          </div>
        </div>
      )}
      {mail.mailOpened && mail.hasMail && <MailPane f={f} settings={settings} hidden={view.kind !== "mail"} />}
      {frames.driveOpened && (
        <Suspense fallback={null}>
          <DriveView hidden={view.kind !== "drive"} />
        </Suspense>
      )}
      {view.kind === "search" && (
        <Suspense fallback={null}>
          <SearchView query={f.searchQuery} onOpen={(id) => f.go({ kind: "chat", id })} />
        </Suspense>
      )}
      <SettingsDialog f={f} settings={settings} />
      {shownApp && <AppFrameBar f={f} settings={settings} shownApp={shownApp} />}
      <AppFrames apps={apps} view={view} frames={frames} />
    </div>
  );
}
