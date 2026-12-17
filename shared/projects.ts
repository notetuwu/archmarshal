// Projects (the Projects section of the left bar, shaped like Claude desktop's): a folder with several chats that can
// work at the same time, each with its own model, and that can message each other and start one another. What the
// server and the page say to each other about them, and about turns that run on the server by themselves ("runs").

import type { CodeAllow } from "./code";
import type { ProjectOffice } from "./office";
import type { ProjectTests } from "./tests";

/** A project: its folder, its chats (newest first), and what a new chat in it starts with. Kept in data/projects/. */
export interface Project {
  id: string;
  name: string;
  folder: string;
  createdAt: number;
  updatedAt: number;
  chats: string[];
  defaults: { model: string; allow: CodeAllow };
  /** Standing instructions every chat of the project is given (like a CLAUDE.md the person writes here). */
  instructions?: string;
  /** More folders that belong to the project, besides `folder` (a client's deployment of the app, a shared library):
   *  every chat of the project can read and change files in them too. `name`: what it's shown by (its last part when
   *  unset). A chat that works in a copy of its own has only the main folder copied: these are shared. */
  folders?: { path: string; name?: string }[];
  /** Files the model must not read or change: patterns, each relative to any of the project's folders ("**" for any
   *  folders, "*" within a name). Unset: DEFAULT_HIDE; an empty list: nothing is kept from it. The person sees these
   *  files in their own file side bar all the same. */
  hide?: string[];
  /** The project's tests (server/code/tests.ts). Set only from the project's page (PATCH with `tests`, which the
   *  server takes from a page of this computer only), never by a model's tool or an app. Unset: off, and not shown. */
  tests?: ProjectTests;
  /** The project's office: its rooms, their looks, who sits where (shared/office.ts). Unset: one open office. */
  office?: ProjectOffice;
}

/** What's kept from the model in a project that doesn't say otherwise: keys and credentials, .env files, databases
 *  and their backups. */
export const DEFAULT_HIDE = [
  "**/.env",
  "**/.env.*",
  "**/*.pem",
  "**/*.key",
  "**/*_key",
  "**/*_key.pub",
  "**/id_rsa*",
  "**/id_ed25519*",
  "**/*.db",
  "**/*.sqlite",
  "**/*.sqlite3",
  "**/data/backups/**",
];

/** Where a project's chat works: in the project's folder itself, or in a copy of its own (a git worktree on a branch
 *  of its own, under data/worktrees/), so chats that work at the same time don't change each other's files. */
export interface ChatPlace {
  kind: "folder" | "worktree";
  /** The folder it works in (the project's, or its worktree's). */
  path: string;
  /** A worktree's branch, and the commit it started from. */
  branch?: string;
  base?: string;
  /** A worktree whose work went back into the project's folder ("merged"), or was thrown away. */
  ended?: "merged" | "discarded";
}

/** What a chat is doing, for the dots in the left bar and the project's list (Claude desktop's session states). */
export type RunState = "idle" | "working" | "waiting" | "error";
export interface HelperRun {
  id: string;
  name: string;
  state: "working" | "waiting" | "done" | "error";
  doing?: string;
  since: number;
}
export interface ChatRun {
  chatId: string;
  state: RunState;
  /** In a few words, while working ("Editing src/app.ts", "Writing a Grep call"); why, when "error"; what it waits
   *  for, when "waiting" (an OK, an answer, a plan to approve). */
  doing?: string;
  /** When the turn started (working, waiting) or ended. */
  since: number;
  model?: string;
  /** The helpers the model has in this turn (Claude's subagents: the harness's Task tool), while the turn runs. */
  helpers?: HelperRun[];
  /** Chats this one was started by (a master), or that it started. */
  startedBy?: string;
  /** What the person sent while it works, not picked up yet (see Queued below). */
  queue?: Queued[];
}

/** GET /api/projects: every project, with its chats as the left bar lists them. */
export interface ProjectSummary {
  id: string;
  name: string;
  folder: string;
  updatedAt: number;
  /** The project's other folders (Project.folders), when it has any. */
  folders?: { path: string; name?: string }[];
  chats: {
    id: string;
    title: string;
    updatedAt: number;
    model?: string;
    place: ChatPlace;
    run: ChatRun;
    startedBy?: string;
    color: number;
    /** The last thing said in it, as one line (its last paragraph): by the person ("user"), the model, or another chat;
     *  `cut`: that answer was cut off (the server stopped while it was written). */
    last?: { text: string; from: "user" | "assistant" | "chat"; at: number; cut?: boolean };
    /** The helpers (Claude's subagents) its turns of the last two weeks had, the latest last, at most 12: the office
     *  keeps them at their desks once the turn is over (ChatRun.helpers has them only while it runs). */
    helpers?: { id: string; name: string; at: number }[];
  }[];
}

/** How the person left a project's page, kept with the project (data/project-views/<id>.json) so it comes back the
 *  same whatever the browser kept (its storage is per address, and the port can change). GET and PUT
 *  /api/projects/:id/view; a PUT may send only some of it, `opened` is merged (the later time wins). */
export interface ProjectLayout {
  /** The chats' tiles: code/space.ts's kept tree, a tab's path being its chat's id ("overview": the project's home). */
  tiles?: unknown;
  /** The tab in front in the tile that had the focus. */
  front?: string;
  /** The chats' side is hidden (the head's button, or its command): they keep working, and come back as they were. */
  chatOff?: boolean;
  /** When each chat was last in sight on the page, by chat (ms). */
  opened?: Record<string, number>;
  /** The files opened last in the project's folder, the last one first (paths as the code view names them). */
  files?: { path: string; at: number }[];
  /** The code view's own: its open files and the widths of the files and the chat, as it keeps them in the browser;
   *  given back to a browser that doesn't have them. */
  code?: { panes?: unknown; sideW?: number; chatW?: number };
  /** When the person last left the page (what happened since is counted from then). */
  left?: number;
  /** When it was last saved. */
  at?: number;
}

// ---- Routes (server/projects.ts) ----
// GET    /api/projects                         → ProjectSummary[]
// GET    /api/projects/:id                     → Project & ProjectSummary
// POST   /api/projects {folder, name?, fromChat?} → Project. fromChat: a code chat becomes the project's first chat
//        (its folder is the project's; it works in the folder itself).
// PATCH  /api/projects/:id {name?, defaults?, instructions?, folders?, hide?} → Project. folders: all of the extra ones
//        (at most 8; each the full path of a folder that exists, not the main folder, none inside another of the
//        project's folders); hide: all of the patterns (null: back to DEFAULT_HIDE).
// DELETE /api/projects/:id                     → {ok}. Its chats stay, as ordinary chats; worktrees are left as they are.
// POST   /api/projects/:id/chats {model?, allow?, place?: "folder"|"worktree", title?, text?} → {chatId}. A new chat of
//        the project (model and allow default to the project's). With `text`, its first turn starts at once (a run).
// GET    /api/projects/:id/chats/:chatId/diff  → {files: {path, git: "M"|"A"|"D", added, removed}[], patch: string}: what
//        a worktree chat changed against where it started (committed or not).
// POST   /api/projects/:id/chats/:chatId/merge → {ok, merged: string[]} or 409 {error, conflicts: string[]}: commits the
//        worktree's changes and merges its branch into the project folder's branch; the worktree is then removed.
// POST   /api/projects/:id/chats/:chatId/discard → {ok}: the worktree and its branch are removed, its work dropped.
// PATCH  /api/projects/:id {tests: ProjectTests | null} → Project: the project's tests (shared/tests.ts, with its routes).
// GET    /api/projects/:id/view               → ProjectLayout ({} when it was never saved)
// PUT    /api/projects/:id/view  ProjectLayout → ProjectLayout: how the person left the project's page.

// ---- Runs (server/runs.ts): turns that go on without the page ----
// A turn of any chat (code or not) runs on the server until it's done, whether or not a page is watching: closing
// the tab, reloading, or opening another chat doesn't stop it. Only Stop does.
// POST /api/runs {chatId?, text, images?, model, tools, focus?, research?, code?} → {chatId}. Starts a turn (the same
//      request as POST /api/chat). 409 when that chat already has a turn running.
// GET  /api/runs/:chatId/events → ndjson: every ChatEvent of the turn running now, from its start, then live, ending
//      with "done"/"error"; when nothing runs, just {type:"done"}. Any number of pages can watch.
// POST /api/runs/:chatId/stop → {ok}
// GET  /api/runs → ChatRun[] for every chat that has run since the server started (idle ones included, with `since`).
// GET  /api/runs/watch → server-sent events: one ChatRun per `data:` line whenever a chat's state or `doing` changes.

// ---- Chats talking to chats (server/own/chats.ts, served to code chats by server/code/mcp.ts) ----
// A code chat is given these tools (an MCP server Archmarshal serves itself at /mcp/<token>, one token per run, so it
// knows which chat calls); they are Archmarshal's own tools, which plain chats and the conductor have too. The names
// as the model sees them (the full list, with chat_stop, chat_rename and go_to: own/chats.ts):
//   chats_list(words?, project?, state?, mine?)  chats: id, title, project, model, state; in a project's chat without
//                                              anything given, that project's.
//   chat_send(chat, message, wait?)            a message to another chat: it starts a turn there with "Message from
//                                              <this chat's title>: …"; wait: until that chat answers, and its answer
//                                              is the result. A chat that is working gets it after its turn. Not asked
//                                              within the project, or to a chat this one started; else asked.
//   chat_start(message, project?, model?, title?, mode?, place?, wait?)  a new chat; in a project's chat without
//                                              project, a worker of the project (not asked), told who started it and to
//                                              answer there. wait: until it's done, with its final answer as the result.
//   chat_read(chat, messages?)                 another chat's last answer (or last messages), and what it's doing.
//   models_list()                              the models a new chat can use (id, name, local, whether it can code).
// Limits: no chat may message itself; at most 4 chats started and 12 messages sent per turn, at most 3 levels deep, 8
// messages from chats in a row without the person; a message's turn is
// marked `startedBy`. The person sees each of these calls as a step, and the started chat in the left bar.

/** A message that came from another chat: how its turn's user message is marked (Chat.messages[].from). */
export interface FromChat {
  chatId: string;
  title: string;
}

// ---- Messages sent while a chat works (the queue above the message box, as in Claude desktop) ----
// The person can keep writing while a turn runs. What they send then waits in the chat's queue:
//   - a code chat picks it up by itself at the next break between two steps (as Claude Code does: the message is
//     handed to the running harness, which reads it once the step it's at is through), in the same turn;
//   - any other chat starts on it when the turn is through.
//   Stop ends what it's doing and keeps the queue: it goes on with the next message that waits (to stop for good,
//   take the waiting messages back first, or stop again).
//   "Send now" doesn't wait: what the model is writing or running is interrupted, and it goes on with this message.
// POST   /api/runs/:chatId/queue {text, images?}   → Queued. (Nothing running: the turn simply starts, as POST /api/runs.)
// DELETE /api/runs/:chatId/queue/:id               → {ok} (takes it back; 409 once it was picked up)
// POST   /api/runs/:chatId/queue/:id/now           → {ok}
// PATCH  /api/runs/:chatId/queue/:id {text}        → Queued (edited while it waits)
// The queue is part of ChatRun (`queue`), so /api/runs/watch says when it changes; and in the turn's events a message
// that was picked up arrives as {type: "queued", id, text, images?} at the place in the answer where the model got it
// (the page then shows it as a message of the person's in the middle of the answer, and drops it from the queue).
export interface Queued {
  id: string;
  text: string;
  images?: { type: string; data: string }[];
  at: number;
}
