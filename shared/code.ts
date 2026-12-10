// Code mode (the Code switch in the message box): the chat works in a folder on this computer through the Claude Code
// harness, which reads, edits and runs things there. What the server and the page say to each other about it.

/** How much the harness may do without asking: "ask": reading only, everything else is asked in the page; "edits":
 *  it also changes files in the folder without asking (commands are asked); "all": nothing is asked. */
export type CodeAllow = "ask" | "edits" | "all";

/** What a chat in code mode keeps: the folder it works in, the harness's session (so the next message goes on where
 *  the last ended), and how much is allowed. */
export interface CodeState { folder: string; session?: string; allow: CodeAllow }

/** One thing the harness did in an answer (a part of it, shown as a step that opens). */
export interface CodeStep {
  type: "code"; id: string;
  /** The harness's own name for the tool ("Bash", "Read", "Edit", "Write", "Glob", "Grep", "TodoWrite", "WebFetch", "Task"…). */
  tool: string;
  kind: "run" | "read" | "edit" | "write" | "search" | "todo" | "web" | "agent" | "question" | "other";
  /** In plain words, past tense once done: "Ran npm test", "Edited src/app.ts", "Read package.json". */
  label: string;
  /** "asking": waiting for the person to allow it (`ask` says what); "denied": they said no, or it wasn't allowed. */
  status: "running" | "asking" | "done" | "error" | "denied";
  note?: string;
  /** The file it's about: relative to the folder, forward slashes (absolute when it's outside the folder). */
  file?: string;
  /** The first line it touched or read (1-based), when known. */
  line?: number;
  /** A command that was run (kind "run"), or the pattern searched for. */
  command?: string;
  /** What came back (a command's output, a search's hits), cut to about 20,000 characters. */
  output?: string;
  /** An edit or a new file: each replaced text and what replaced it ("" for a new file's `old`), each cut to about
   *  20,000 characters; and how many lines went in and out. */
  changes?: { old: string; new: string }[];
  added?: number; removed?: number;
  /** A to-do list the harness keeps (kind "todo"): as it stands after this step. */
  todos?: { text: string; status: "pending" | "in_progress" | "completed" }[];
  /** A question the harness asks the person (kind "question", its AskUserQuestion tool): while the step is "asking"
   *  the page shows it in the message box with its answers to pick from; `answers` once answered (by question text). */
  questions?: CodeQuestion[];
  answers?: Record<string, string>;
  /** How long it took, once done. */
  ms?: number;
}

/** One question with answers to pick from (`multi`: several may be picked). The person may always answer in their own
 *  words instead. */
export interface CodeQuestion { q: string; /** A word or two naming it. */ header?: string; options: { label: string; description?: string }[]; multi?: boolean }

/** POST /api/code/approve: the person's answer to a step that is "asking". `always`: and don't ask again for the like
 *  of it in this chat (the server widens what's allowed). */
/** For a question: `answers`, by question text (several picked: joined with ", "); `allow: false` skips it. */
export interface CodeApproval { chatId: string; stepId: string; allow: boolean; always?: boolean; answers?: Record<string, string> }

/** GET /api/code: whether code mode can be used at all (Claude Code is on this computer), and the folders used lately. */
export interface CodeInfo { available: boolean; recent: string[] }

// ---- The folder (server/code/workspace.ts) ----

/** GET /api/code/places: where a folder may be looked for (home, Documents, the drives…). */
export interface Place { path: string; name: string; kind: "home" | "folder" | "drive" }
/** GET /api/code/folders?path=: the folders in one, for the folder picker. `parent`: "" at the top. */
export interface FolderList { path: string; parent: string; folders: { name: string; path: string }[]; /** It has a .git: a hint that it's a project. */ git: boolean }

/** One entry of a folder's listing. `path` is relative to the root, forward slashes. */
export interface TreeEntry {
  name: string; path: string; dir: boolean; size?: number;
  /** Left out of the project by .gitignore, or one of the heavy folders (node_modules, .git, dist): shown dimmed, and
   *  not opened by itself. */
  ignored?: boolean;
  /** Its state in git, when the folder is a repository: modified, added (new, untracked), deleted. */
  git?: "M" | "A" | "D";
}
/** GET /api/code/tree?root=&dir=: one folder's entries (folders first, then files, by name). */
export interface TreeList { dir: string; entries: TreeEntry[] }

/** GET /api/code/file?root=&path=. `text` is absent for a file that isn't text (`binary`) or is too big (`tooBig`).
 *  `head`: the file as git last committed it, when it differs (for showing what changed); absent when the same, new,
 *  or not a repository. */
export interface FileText { path: string; text?: string; size: number; mtime: number; binary?: boolean; tooBig?: boolean; head?: string }
/** PUT /api/code/file {root, path, text, mtime?}: saves; 409 with {error, mtime} when the file changed on disk since
 *  `mtime` (send without mtime to overwrite). Answers {mtime}. */
/** POST /api/code/new {root, path, dir?}, /api/code/rename {root, from, to}, /api/code/delete {root, path}. */

/** GET /api/code/git?root=: the repository's state. */
export interface GitState { repo: boolean; branch: string; changes: { path: string; git: "M" | "A" | "D" }[] }

/** GET /api/code/watch?root= (server-sent events, one JSON object per `data:` line): what changed in the folder, as it
 *  happens, heavy folders left out. "git": the repository's state changed (ask /api/code/git again). */
export type WatchEvent = { type: "change"; path: string; kind: "add" | "change" | "remove"; dir: boolean } | { type: "git" } | { type: "ready" };
