// What the parts of a project's page share: a chat of the project, what the code view tells of a chat, the key of the
// Overview's tab, what the page is given, and reading what the browser keeps.
import type { SettingsAt } from "../../Settings";
import type { ProjectSummary } from "../../../shared/projects";
import type { Theme } from "../../../shared/theme";
import type { AppInfo, ModelList } from "../../../shared/types";
import type { CodeSpaceProps } from "../../code/CodeSpace";

export type PChat = ProjectSummary["chats"][number];
export type Activity = CodeSpaceProps["activity"];
export type Opened = NonNullable<CodeSpaceProps["open"]>;
/** The tab that is the project's home. */
export const HOME = "overview";

export interface Props {
  hidden: boolean;
  project: ProjectSummary;
  theme: Theme;
  models: ModelList;
  model: string;
  apps: AppInfo[];
  /** A chat to open (a click on a message from it, a step that names it), or a file (a chat's go_to); a new `n` each time. */
  show?: { chat?: string; file?: string; tab?: string; n: number } | null;
  onOpenApp: (id: string, target?: unknown) => void;
  onOpenSettings: (at?: SettingsAt) => void;
  onAppChanged: (id: string) => void;
  /** A chat was deleted: the sidebar's list of chats is fetched again. */
  onChatsChanged?: () => void;
}

export const kept = <T>(key: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
};
