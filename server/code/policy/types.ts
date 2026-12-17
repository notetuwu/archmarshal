// The policy's shared shapes: what it's given (PolicyCtx), what it answers (Verdict), and a command as it reads it
// (words and parts), with the small helpers every part uses.
export interface PolicyCtx {
  /** The chat's copy (where commands start, and the only place it may change). */
  cwd: string;
  /** Every folder the chat may read: the copy, the project's folder, the project's other folders. */
  roots: string[];
  /** Whether a path is one of the files kept from the model (scope.ts). */
  hidden?: (file: string) => boolean;
  /** Programs the person allowed for good in this chat ("Always allow" on a program this didn't know). */
  trusted?: string[];
  home?: string;
  /** The computer's folder for temporary files (the harness keeps the output of its background commands there). */
  temp?: string;
  /** "Edit automatically": the person is at the chat, so only what's risky is asked (see above). */
  attended?: boolean;
  /** The folders it may change (left out: only `cwd`). */
  writable?: string[];
  /** Plan mode (judgeLook): only what reads goes, read as loosely as `attended`; what changes things, installs, runs
   *  the project's tools or reaches the network, and what can't be told, is refused. */
  readOnly?: boolean;
}
/** `ask`: why, in plain words (shown where the person is asked). `program`: it was asked only because this program
 *  isn't known here, so an "always" can let the program through from then on. */
export type Verdict = { allow: true } | { ask: string; program?: string };

export const WIN = process.platform === "win32";
export const OK: Verdict = { allow: true };
export const ask = (why: string, program?: string): Verdict => ({ ask: why, ...(program ? { program } : {}) });
export const short = (s: string, n = 70) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export type Shell = "bash" | "ps" | "cmd";
export interface St {
  ctx: PolicyCtx;
  cwd: string;
  shell: Shell;
  depth: number;
  loose?: boolean;
  /** Variables that only ever hold a number (a loop's counter). */ nums?: Set<string>;
}

export interface Word {
  text: string;
  raw: string;
  /** Some of it stood in quotes (or behind a backslash): never a keyword or an operator. */
  quoted: boolean;
  /** The variables in it ($NAME, %NAME%), which the shell fills in: their values aren't known here. */
  vars: string[];
  /** (Attended.) The commands that stand inside it ($(…), backticks): each is judged as the command it is. */
  subs?: string[];
  /** PowerShell: a script block { … } (its inside), or a table @{ … } (`data`). */
  block?: boolean;
  data?: boolean;
}
export interface Seg {
  words: Word[];
  redirects: { op: string; target: Word }[];
  /** What stands before it: "" (the start), "&&", "||", ";", "|", "&", "(" or ")". */
  before: string;
  /** Text given to it as its input (<<EOF … EOF); `quoted`: taken as it is, nothing in it filled in by the shell. */
  heredoc?: { quoted: boolean; body: string };
}

/** Refusals in plan mode, by what they are (planRefusal words them for the model). */
export const changes = (what: string): Verdict => ask(`CHANGES: ${what}`);
export const unsure = (what: string): Verdict => ask(`UNSURE: ${what}`);
