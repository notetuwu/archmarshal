// The Overview's types: a chat of the project, its helpers, and what the Overview and its head are given.
import type { ChatRun, ProjectSummary } from "../../../shared/projects";
import type { LoopState } from "../../../shared/loop";
import type { ModelList } from "../../../shared/types";
import type { helpersOf } from "../parts";

export type PChat = ProjectSummary["chats"][number];
export type Family = ReturnType<typeof helpersOf>;

export interface HomeProps {
  project: ProjectSummary;
  runs: Record<string, ChatRun>;
  loops: Record<string, LoopState>;
  models: ModelList;
  family: Family;
  /** When each chat was last in sight, and when the person last left the page (what's new is counted from these). */
  opened: Record<string, number>;
  left?: number;
  /** The chats in sight in a tile now. */
  inSight: Set<string>;
  /** The files opened last in the project's folder, the last one first. */
  files: { path: string; at: number }[];
  /** Whether the Overview is in sight (the branch and changes are read again when it comes back). */
  shown: boolean;
  onOpen: (chat: string) => void;
  onBeside: (chat: string) => void;
  onOpenFile: (path: string) => void;
  onRename: (chat: string, title: string) => void;
  onDelete: (chat: string) => Promise<void>;
  onRenameProject: (name: string) => void;
}
