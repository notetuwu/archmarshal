// A project's automations (server/src/automations/): a few steps that run by themselves in the project's folder, as
// the person: after a command a chat ran, when something changed on the disk, after a chat's turn, or at a time.
//
// They run as the person without asking, so only the person makes one count: what saves, switches or runs one is taken
// only from a page of this computer (a browser's own request: a local Origin and Sec-Fetch-Site "same-origin");
// anything else gets 403. A chat may propose one (automation_write, server/src/own/automations/): the person reads
// every step, command and script whole, in every mode, and only their yes keeps it.
//
// GET    /api/projects/:id/automations            → AutomationsState
// POST   /api/projects/:id/automations            {name, on, start, steps} → Automation
// PUT    /api/projects/:id/automations/:aid       the same, in place of that one
// PATCH  /api/projects/:id/automations/:aid       {on}
// DELETE /api/projects/:id/automations/:aid
// POST   /api/projects/:id/automations/:aid/run   → AutomationRun     /stop → {ok}
// GET    /api/projects/:id/automations/:aid/last  → AutomationRun with its output

/** What starts one, besides a click on Run ("hand": only that). */
export type AutomationStart =
  | { kind: "hand" }
  /** A chat ran it in the project's folder and it worked (or another automation did). */
  | { kind: "command"; command: string }
  /** Something at this path changed, and has been quiet for a moment. */
  | { kind: "files"; path: string }
  /** A chat in the project's folder finished a turn that changed files. */
  | { kind: "turn" }
  /** "HH:MM", this computer's time. */
  | { kind: "daily"; at: string }
  | { kind: "every"; minutes: number };
export type ScriptLang = "powershell" | "bash" | "python" | "node";
export type AutomationStep =
  /** Into the folder `to`, in place of what has the same name there. */
  | { do: "copy" | "move"; from: string; to: string }
  /** Into the file `to`. */
  | { do: "zip"; from: string; to: string }
  | { do: "delete"; path: string }
  | { do: "run"; command: string }
  | { do: "script"; lang: ScriptLang; text: string };
export interface Automation {
  id: string;
  name: string;
  /** It starts by itself. Off: only by hand. */
  on: boolean;
  start: AutomationStart;
  steps: AutomationStep[];
  /** When it was last saved or switched on. */
  since: number;
  /** A chat wrote it (its id); the person said yes to it. */
  byChat?: string;
}
/** One as it's written on the page, before it's kept. */
export type AutomationDraft = Pick<Automation, "name" | "on" | "start" | "steps"> & { id?: string };

/** One run. `output` only when one run is asked for. */
export interface AutomationRun {
  id: string;
  automation: string;
  by: "hand" | "command" | "files" | "turn" | "time";
  state: "running" | "done" | "failed" | "stopped" | "timeout";
  startedAt: number;
  ms?: number;
  /** What went wrong. */
  note?: string;
  output?: string;
}
export interface AutomationsState {
  list: Automation[];
  /** Each one's latest run, without its output. */
  last: AutomationRun[];
}
