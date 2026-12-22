// The left bar of the frame, given what it lists and what its buttons do.
import type { SettingsView } from "../../shared/types";
import { api } from "../api";
import { Sidebar } from "../Sidebar";
import type { Frame } from "./useFrame";

export function FrameSidebar({ f, settings }: { f: Frame; settings: SettingsView }) {
  const { view, chat, projects, terms, frames } = f;
  const pj = projects.pj;
  return (
    <Sidebar
      theme={settings.theme}
      side={settings.side}
      onUpdateApp={f.updateApp}
      view={view}
      settingsOpen={f.settingsAt?.place}
      onSettings={f.openSettings}
      chats={f.chats}
      apps={f.apps}
      narrow={f.layout.folded}
      onNarrow={f.layout.toggleNarrow}
      onProjectChat={projects.openProject}
      // (How it was left is asked for as the pointer comes, so it's there at the click.)
      onNearProject={(id) => void import("../projects/keep").then((k) => k.knownLayout(id) || k.loadLayout(id))}
      onNewProject={projects.newProject}
      onDeleteProject={projects.deleteProject}
      canBeProject={projects.canBeProject}
      onMakeProject={projects.makeFromChat}
      onRenameProject={projects.renameProject}
      onView={f.go}
      onOpenApp={frames.openApp}
      badges={{ mail: f.mail.mailUnread }}
      activity={frames.activity.byApp}
      games={f.games}
      onGames={() => f.setGames((g) => !g)}
      onNewChat={() => f.go({ kind: "chat", id: null })}
      termOpen={terms.termOpen}
      onTerm={terms.toggleTerm}
      savedTerms={terms.termSaved}
      liveTerms={terms.liveTerms}
      onOpenSavedTerm={terms.openSavedTerm}
      onNewSavedTerm={() => terms.setSavedDlg({})}
      onEditSavedTerm={(t) => terms.setSavedDlg({ entry: t })}
      onDeleteSavedTerm={terms.removeSavedTerm}
      onRenameChat={f.renameChat}
      onDeleteChat={async (id) => {
        await api(`/api/chats/${id}`, { method: "DELETE" });
        if (chat.chatId === id) {
          chat.freshChat();
          if (view.kind === "chat") f.setView({ kind: "chat", id: null });
        }
        if (chat.parked?.id === id) chat.setParked(null);
        f.refreshChats();
        pj.refresh();
      }}
    />
  );
}
