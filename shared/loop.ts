// "Keep going" (a mode of a project's chat, beside Ask before edits / Edit automatically / Plan / Bypass): from one
// ask the chat builds, runs what it built, looks at it, has it judged against a checklist of what "done" means, and
// goes round again until it's complete, unattended. What the server and the page say to each other about it.
// (TODO.md, "First: the self-improvement mode", says why it is shaped this way.)

/** One thing that has to be true for the work to be done. */
export interface LoopItem {
  id: string;
  text: string;
  /** "open": not yet; "done": met, with `evidence`; "dropped": the person took it off the list. */
  state: "open" | "done" | "dropped";
  /** Why it counts as met (or what's still wrong with it), in a sentence, with what shows it (a test's name, a
   *  screenshot's file, an error). */
  evidence?: string;
  /** Who said so last: an automatic check, the judge, the builder itself (which alone never makes it "done"), the person. */
  by?: "check" | "judge" | "builder" | "person";
  /** Added by the person, not from the plan. */
  own?: boolean;
}

/** An automatic check of a round: no opinion in it. */
export interface LoopCheck {
  name: string;
  ok: boolean;
  /** What it found, cut to a few lines. */ detail?: string;
}

/** One round: the builder worked, its work was committed, checked, looked at, and (some rounds) judged. */
export interface LoopRound {
  n: number;
  startedAt: number;
  endedAt?: number;
  /** The commit of the round's work in the chat's copy ("" when it changed nothing). */
  commit?: string;
  /** Files changed, lines in and out. */
  changed?: { files: number; added: number; removed: number };
  /** What the builder said it did, in a sentence or two. */
  summary?: string;
  checks?: LoopCheck[];
  /** Screenshots taken of what was built: names under GET /api/loop/:chatId/shot/<name>, with what each shows. */
  shots?: { name: string; of: string }[];
  /** The judge's verdict, on the rounds it looked: what's still missing or broken, most important first. */
  verdict?: { by: string; done: boolean; missing: string[]; at: number };
  /** Why the round ended other than normally ("the model didn't answer", "stopped", "cut off by a restart"). */
  note?: string;
}

export type LoopStatus =
  | "planning" // writing the checklist
  | "building" // the builder's turn runs
  | "checking" // committing, automatic checks, screenshots
  | "judging" // the judge looks
  | "waiting" // a step wants the person's OK (a dangerous action): it goes on when that's answered
  | "holding" // the model crawls or isn't there (the card is busy): it waits and tries again by itself
  | "paused" // by the person
  | "done" // the judge says everything on the list is met
  | "stopped" // by the person, or a limit was reached (`why`)
  | "failed"; // it can't go on (`why`)

/** A chat's loop: kept in the chat (Chat.loop), so it survives a restart of the server and goes on from the round it
 *  was at. */
export interface LoopState {
  /** What was asked, as the person wrote it (and, when it was sharpened first, as it was sent). */
  goal: string;
  status: LoopStatus;
  /** For "stopped", "failed", "holding", "waiting": why, in plain words. */
  why?: string;
  items: LoopItem[];
  rounds: LoopRound[];
  /** What it assumed where it would otherwise have asked, and the questions it keeps for the end. */
  assumptions: string[];
  questions: string[];
  /** The limits: rounds, minutes of work in all. And how often the judge looks (every n-th round; it always looks
   *  when the builder says it's done). */
  maxRounds: number;
  maxMinutes: number;
  judgeEvery: number;
  /** The models: who judges the rounds ("" = the builder's own model, in a fresh conversation each time), and who
   *  gives the final verdict before "done" ("" = the same as `judge`). */
  judge: string;
  finalJudge: string;
  /** Say only what's necessary (see Chat.quiet). */
  quiet: boolean;
  startedAt: number;
  endedAt?: number;
  /** Minutes of actual work so far (not the waiting). */
  workedMinutes: number;
  /** (Added by the loop.) Pause was asked while a step runs: it becomes "paused" when that step is through. */
  pausing?: boolean;
  /** (Added by the loop.) What it is doing right now, in one plain sentence that changes as it goes ("Round 2: building
   *  (open: the narrow-window layout)", "The judge is looking at 3 screenshots and the changes"). Gone when it has ended. */
  doing?: string;
  /** (Added by the loop.) With "stopped": it looks finished (the last rounds changed almost nothing and only gathered
   *  proof), so it's to be told as a good end, to be reviewed. */
  likelyDone?: boolean;
}

/** POST /api/loop/start: a new chat of the project, in a separate copy, started on the ask. */
export interface LoopStart {
  project: string;
  text: string;
  model: string;
  images?: { type: string; data: string }[];
  maxRounds?: number;
  maxMinutes?: number;
  judgeEvery?: number;
  judge?: string;
  finalJudge?: string;
  quiet?: boolean;
}
export const LOOP_DEFAULTS = { maxRounds: 12, maxMinutes: 240, judgeEvery: 2, quiet: true };

// ---- Routes (server/loop.ts) ----
// POST /api/loop/start LoopStart            → {chatId}. 400 when the project's folder isn't a git repository with a
//                                             commit (the loop needs a copy to work in and to commit its rounds to).
// GET  /api/loop/:chatId                    → LoopState (404: that chat has none)
// POST /api/loop/:chatId/pause | resume | stop → LoopState. Pause lets the running step finish, then waits. Resume
//                                             also takes up a loop that "stopped" on a limit or "failed" (with
//                                             {maxRounds?, maxMinutes?} to give it more).
// PATCH /api/loop/:chatId {items?: LoopItem[], maxRounds?, maxMinutes?, judgeEvery?, judge?, finalJudge?, quiet?}
//                                           → LoopState. The person edits the checklist at any time (add, reword,
//                                             drop, tick): the next round is told.
// POST /api/loop/:chatId/say {text}         → {ok}: a note for the builder, given to it at the start of its next round
//                                             (or queued into the running one, as any message is).
// GET  /api/loop/:chatId/shot/<name>        → the screenshot (image/png)
// GET  /api/loop/watch                      → server-sent events: {chatId, loop: LoopState} whenever one changes (for
//                                             the project's overview, the loop's panel and the notifications).
// The chat's turns are ordinary runs (server/runs.ts): the page watches them as it watches any chat. Bringing the work
// into the project is the separate copy's own "Bring into the project".

// ---- What the builder is given (server/code/mcp.ts, for a chat with a loop) ----
// Besides its files and commands, these tools:
//   browser_open(url)            opens a page in a browser of its own (headless), waits for it to load; answers with its
//                                title, how it loaded, and the errors of its console.
//   browser_screenshot(full?)    a picture of the page as it is now: the model sees it, and it's kept for the round.
//   browser_click(text|selector) / browser_type(selector, text, enter?) / browser_scroll(to) / browser_text()
//                                using the page as a person would; browser_text gives what's written on it.
//   browser_console()            the console's errors and failed requests since the page opened.
//   loop_note(kind: "assumption"|"question", text)   instead of asking the person.
//   loop_item(id, done, evidence)   its own view of an item (never final: the checks and the judge decide).
//   loop_done(summary)           "I think everything on the list is met": ends its turn; the judge looks next.
// Any chat in code mode may get the browser tools (the person's own "look at this page"); the loop_ ones only a loop.

// ---- What it may do without asking (server/code/policy.ts): CodeAllow "loop" ----
// In its own copy: read, write and delete files; run the project's own tools (package managers, node, python, cargo,
// go, build and test runners, git without push or anything that reaches a remote, starting the app on this computer,
// the usual shell reading commands). Asked first, with a notification, the run waiting: anything that names a path
// outside the copy (other than reading the project's other folders), reaches the network other than to fetch packages
// or to talk to this computer, uses ssh/scp/rsync/docker push/deploy tools, changes the system (installers, the
// registry, services, shutdown), deletes outside the copy, or names a file kept from the model. A command it can't
// judge is asked. The person's "Always allow" holds for the rest of the loop.
