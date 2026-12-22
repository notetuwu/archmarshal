// What the office's parts share: a chat of the project, what the office is given, the states people can be in, and how
// long an idle chat keeps its desk.
import type { ChatRun, ProjectSummary } from "../../../shared/projects";
import type { ProjectOffice } from "../../../shared/office";
import type { SeatState } from "../office-art";

export type PChat = ProjectSummary["chats"][number];
export interface OfficeProps {
  project: ProjectSummary;
  runs: Record<string, ChatRun>;
  /** The office as it's kept; undefined: not set up. */
  office?: ProjectOffice;
  /** Finished since the person last looked at it. */
  isNew: (chat: PChat) => boolean;
  /** When each chat was last in sight (ms), as far as it's known. */
  seenAt: Record<string, number>;
  /** The model that suggests rooms (what the project's chats start with), and what it's called. */
  model: string;
  modelName: string;
  /** Keeps it; false: that failed (the project's page says why). */
  onSave: (office: ProjectOffice) => Promise<boolean>;
  onOpen: (chat: string) => void;
  /** Deletes the chat for good (as the left bar's Delete); throws with why it couldn't. */
  onFire: (chat: string) => Promise<void>;
  /** The tab is the one in front. */
  shown: boolean;
}

/** The order the states are listed in, and their texts' keys. */
export const STATES: Record<SeatState, string> = {
  working: "office.state.working",
  waiting: "office.state.waiting",
  error: "office.state.error",
  done: "office.state.done",
  idle: "office.state.idle",
};
/** The board's place among the rooms (no room of the person's has such an id). */
export const BOARD = "#board",
  IDLE_BOARD = "#idle-board";
/** A chat the person started moves to the idle board when it wasn't opened for this long and they've started this many
 *  others since. (Time alone moves nobody: after a holiday everyone still sits where they did.) */
export const UNOPENED = 3 * 24 * 3600_000,
  STARTED_SINCE = 3;
/** An idle chat keeps its desk this long; of older ones a room shows only as many as make up a small row. */
export const RECENT = 14 * 24 * 3600_000,
  AT_LEAST = 4,
  AT_MOST = 12;
