// What a terminal tab is and what the drawer can do to one (Term.tsx), kept apart so the drawer and the saved
// terminals can name them without loading the terminal.
import type { TermInfo } from "../../shared/term";

/** What a tab is (a session, as the page keeps it). */
export interface Tab extends Omit<TermInfo, "alive" | "cols" | "rows" | "startedAt"> {}

/** What the drawer can do to a terminal (its tab's menu). */
export interface TermHandle {
  clear(): void;
  find(): void;
  focus(): void;
  copyAll(): Promise<void>;
}

/** How the line to the session stands: connecting, on, trying again, gone for good, or its shell ended. */
export type Net = "wait" | "on" | "retry" | "gone" | "end";

/** What was found by Ctrl+F: where each match is (buffer row, column, length). */
export interface Hit {
  row: number;
  col: number;
  len: number;
}
