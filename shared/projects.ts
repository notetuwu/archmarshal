// Projects (the Projects section of the left bar, shaped like Claude desktop's): a folder with several chats that can
// work at the same time, each with its own model, and that can message each other and start one another. What the
// server and the page say to each other about them, and about turns that run on the server by themselves ("runs").

import type { CodeAllow } from "./code";
import type { ProjectOffice } from "./office";
import type { ProjectTests } from "./tests";
import type { Queued } from "./runs";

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
  /** The project's tests (server/code/tests/). Set only from the project's page (PATCH with `tests`, which the
   *  server takes from a page of this computer only), never by a model's tool or an app. Unset: off, and not shown. */
  tests?: ProjectTests;
  /** The project's office: its rooms, their looks, who sits where (shared/office.ts). Unset: one open office. */
  office?: ProjectOffice;
  /** What it wears in the lists: an icon's name (src/icons.tsx) or a picture ("pic:<file>", data/app-icons), and a
   *  colour (#rrggbb). Unset: a plain folder. */
  icon?: string;
  color?: string;
  /** It stands first in the lists. */
  pinned?: boolean;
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
  /** Its icon and colour (Project). */
  icon?: string;
  color?: string;
  /** It stands first in the lists. */
  pinned?: boolean;
  /** The project's other folders (Project.folders), when it has any. */
  folders?: { path: string; name?: string }[];
  chats: {
    id: string;
    title: string;
    createdAt: number;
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

// ---- Routes (server/projects/) ----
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

// Runs, chats talking to chats and the queue: runs.ts.
export type { FromChat, Queued } from "./runs";
