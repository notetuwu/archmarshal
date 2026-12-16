// The Update button of a local model program (Settings → Local models → Strata, Ollama): what the server tells the page.

export interface ProgramUpdateStatus {
  /** Installed on this computer (and the address in Settings is this computer's): there is something to update. */
  managed: boolean;
  /** Its version now, "" when it can't be read. */
  installed: string;
  /** What is newer, in the official source's words; "" when nothing is, or that couldn't be asked. */
  latest: string;
  /** null: it couldn't be asked (`checkError` says why). */
  newer: boolean | null;
  checkError: string;
  /** Why it can't be updated right now; "" when it can. */
  blocked: string;
  /** false: updating from here isn't possible on this system; `command` is what to run instead. */
  canRun: boolean;
  command: string;
  job: { phase: "idle" | "running" | "done" | "error"; step: string; pct: number | null; error: string };
}
