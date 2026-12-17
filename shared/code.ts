// Code mode (the Code switch in the message box): the chat works in a folder on this computer through the Claude Code
// harness, which reads, edits and runs things there. What the server and the page say to each other about it.

/** How much the harness may do without asking: "ask": reading only, everything else is asked in the page; "edits":
 *  it also changes files in the folder without asking (commands are asked); "all": nothing is asked. */
/** "plan" (Claude Code's plan mode): it only reads and works out a plan, which the person approves (a step of kind
 *  "plan") before anything is changed. */
/** "loop" (Keep going, shared/loop.ts): unattended in its own copy; the usual work isn't asked, anything dangerous is. */
/** "edits" is shown as Auto: Claude Code's auto mode, whose safety check asks only what's risky. With a Claude model
 *  that's Claude Code's own (Anthropic's servers judge); with another, the model judges by the same rules
 *  (server/code/autocheck.ts). */
export type CodeAllow = "ask" | "edits" | "all" | "plan" | "loop";

/** What a chat in code mode keeps: the folder it works in, the harness's session (so the next message goes on where
 *  the last ended), and how much is allowed. */
export interface CodeState {
  folder: string;
  session?: string;
  allow: CodeAllow;
  /** How full the harness's context was when it last said (shared/types/). */ context?: import("./types").ContextUse;
  /** The next turn goes on in a copy of `session` (a new session id), cut after its message `at` when given: a message
   *  was sent anew, or the chat was continued in a new one. Gone once the harness has started on it. */
  fork?: { at?: string };
}

/** One thing the harness did in an answer (a part of it, shown as a step that opens). */
export interface CodeStep {
  type: "code";
  id: string;
  /** The harness's own name for the tool ("Bash", "Read", "Edit", "Write", "Glob", "Grep", "TodoWrite", "WebFetch", "Task"…). */
  tool: string;
  kind: "run" | "read" | "edit" | "write" | "search" | "todo" | "web" | "agent" | "question" | "plan" | "other";
  /** In plain words, past tense once done: "Ran npm test", "Edited src/app.ts", "Read package.json". */
  label: string;
  /** "asking": waiting for the person to allow it (`ask` says what); "denied": they said no, or it wasn't allowed. */
  status: "running" | "asking" | "done" | "error" | "denied";
  note?: string;
  /** The file it's about: relative to the folder, forward slashes (absolute when it's outside the folder). */
  file?: string;
  /** A file in one of the project's other folders (Project.folders): that folder, in full. `file` then starts with
   *  the folder's name ("grace commissions/hosting/nginx.conf"); what follows the name is the path in `root`. */
  root?: string;
  /** The first line it touched or read (1-based), when known. */
  line?: number;
  /** A command that was run (kind "run"), or the pattern searched for. */
  command?: string;
  /** What came back (a command's output, a search's hits), cut to about 20,000 characters. */
  output?: string;
  /** Only in what the page is sent (shared/step-cut.ts): `output` and `command` were cut to their start and end, and
   *  these are their full lengths. GET /api/chats/<chat>/steps/<step> answers them in full. Never on disk. */
  cut?: { output?: number; command?: number };
  /** An edit or a new file: each replaced text and what replaced it ("" for a new file's `old`), each cut to about
   *  20,000 characters; and how many lines went in and out. */
  changes?: { old: string; new: string }[];
  added?: number;
  removed?: number;
  /** A to-do list the harness keeps (kind "todo"): as it stands after this step. */
  todos?: { text: string; status: "pending" | "in_progress" | "completed" }[];
  /** A question the harness asks the person (kind "question", its AskUserQuestion tool): while the step is "asking"
   *  the page shows it in the message box with its answers to pick from; `answers` once answered (by question text). */
  questions?: CodeQuestion[];
  answers?: Record<string, string>;
  /** "denied" by the app, not the person: a model on this computer was going round in circles (server/code/circles/),
   *  and `note` says what it was told instead. */
  circled?: true;
  /** Plan mode: the plan it wants to carry out (Markdown), shown for approval while the step is "asking". Approving
   *  it (`allow: true`) lets it start, in the mode `CodeApproval.then` names; denying keeps it planning. */
  plan?: string;
  /** A step a helper took (the harness's Task tool): the helper's own step, by its id. The page shows such steps with
   *  their helper, not in the answer's own list. */
  parent?: string;
  /** A helper (kind "agent", the Task tool): what it's called, what it was told, which kind it is when one was
   *  named, and once it's through how many tokens it used. Its report is `output`. */
  name?: string;
  prompt?: string;
  agent?: string;
  tokens?: number;
  /** How long it took, once done. */
  ms?: number;
  /** A picture the chat's browser took in this step (the browser_screenshot tool, kind "web"): its name, served at
   *  GET /api/loop/<chatId>/shot/<name> (for a chat without a loop too). */
  shot?: string;
  /** One of Archmarshal's own tools (server/own/tools/): asked once, never "always" (the page offers no Always
   *  allow); and what it made, offered to open. */
  once?: true;
  /** While such a step asks: the question, in full ("Make the folder C:\… and a project "invoices" on it?"). */
  ask?: string;
  made?: import("./types").Made;
}

/** One question with answers to pick from (`multi`: several may be picked). The person may always answer in their own
 *  words instead. */
export interface CodeQuestion {
  q: string;
  /** A word or two naming it. */ header?: string;
  options: { label: string; description?: string }[];
  multi?: boolean;
}

/** POST /api/code/approve: the person's answer to a step that is "asking". `always`: and don't ask again for the like
 *  of it in this chat (the server widens what's allowed). */
/** For a question: `answers`, by question text (several picked: joined with ", "); `allow: false` skips it. */
export interface CodeApproval {
  chatId: string;
  stepId: string;
  allow: boolean;
  always?: boolean;
  answers?: Record<string, string>;
  /** For a plan: the mode to carry it out in ("ask" or "edits"; default "ask"). */ then?: CodeAllow;
  /** For a denied plan or step: what the person wants instead, in their words. */ say?: string;
}

/** GET /api/code: whether code mode can be used at all (Claude Code is on this computer), and the folders used lately. */
export interface CodeInfo {
  available: boolean;
  recent: string[];
}

// The folder (server/code/workspace/): code-folder.ts.
export type {
  Place,
  FolderList,
  TreeEntry,
  TreeList,
  FileText,
  GitState,
  WatchEvent,
  GitCommit,
  GitLog,
  GitShow,
  GitCommitInfo,
} from "./code-folder";
