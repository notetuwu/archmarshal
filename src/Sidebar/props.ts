// What the left bar (Sidebar.tsx) is given by the App: what's shown, the lists, and what its clicks do.
import type { Activity } from "../../shared/activity";
import type { ProjectSummary } from "../../shared/projects";
import type { SavedTerm } from "../../shared/term";
import type { Theme } from "../../shared/theme";
import type { AppInfo, ChatSummary, SideSettings } from "../../shared/types";
import type { View } from "../App";

export interface Props {
  theme: Theme;
  /** Which parts show (Settings → Features). */
  side: SideSettings;
  /** Installs an app's newer version from the drive it came from. */
  onUpdateApp: (a: AppInfo) => void;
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
  onSettings: (at?: { place: "local" | "theme" | "apps" | "parts" }) => void;
  /** A number to show beside an app (Mail's unread), by its id. */
  badges?: Record<string, number>;
  /** What each app is busy with: a ring in place of its dot. */
  activity?: Record<string, Activity>;
  /** Projects: one is opened, a new one is made (the folder is asked for), and a project's new name or its end (its
   *  chats stay). */
  onProjectChat: (project: string, chat?: string) => void;
  onNearProject: (project: string) => void;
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
