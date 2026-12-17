/** Terminals (server/term.ts, src/term/): a shell on the server, kept running while the page is elsewhere or being
 *  reloaded, with its output streamed over a WebSocket; and the terminals saved in the sidebar, which open from
 *  anywhere — an SSH session with a click, its password (when one is kept, encrypted on this computer) typed with
 *  Enter at the question. */

/** A shell found on this computer, one pick of the menu that opens a new terminal. */
export interface ShellInfo {
  id: string;
  label: string;
}

/** A terminal saved in the sidebar (data/terminals.json): opened with a click from any page. */
export interface SavedTerm {
  id: string;
  name: string;
  kind: "local" | "ssh";
  /** A local one: the shell's id (GET /api/term/shells; empty: the first found, PowerShell on Windows). */
  shell?: string;
  /** A local one: the folder it starts in (empty: home). */
  folder?: string;
  /** An SSH one: where it goes, who it goes as, and the port when it isn't 22. */
  host?: string;
  user?: string;
  port?: number;
}

/** One terminal session on the server. Its output is kept (a short while) so a page that attaches late, or reloads,
 *  sees what happened in it; it ends with the server. */
export interface TermInfo {
  id: string;
  title: string;
  kind: "local" | "ssh";
  /** A saved one: the entry it was started from (its name follows the entry). */
  savedId?: string;
  /** An ad-hoc one: the shell's id, so it can be started again after the server restarted. */
  shell?: string;
  folder: string;
  alive: boolean;
  exitCode?: number;
  cols: number;
  rows: number;
  startedAt: number;
  /** The chat that last ran a command in it (server/own/terminals.ts), and whether that command still runs: the tab
   *  wears a mark for it. */
  chat?: { id: string; title: string; busy: boolean };
}

/** What the server says over a session's WebSocket besides the output itself (binary frames). */
export type TermEvent =
  | { t: "hello"; alive: boolean; exitCode?: number }
  /** The shell ended (its exit code), on its own or because the terminal was closed elsewhere. */
  | { t: "exit"; code: number }
  /** The session is gone (closed elsewhere, or the server restarted); nothing will come of it again. */
  | { t: "gone" }
  /** Something to tell the person (a password that couldn't be typed); shown beside the tabs. */
  | { t: "note"; text: string };
