// What a turn of code mode is given (CodeRun), and the small helpers its parts share.
import type { CodeAllow } from "../../../shared/code";
import type { Chat, ChatEvent, Part, Provider } from "../../../shared/types";
import type { Inbox } from "../../runs";

export interface CodeRun {
  /** What the person sends while the turn works (runs.ts): handed to the harness as it comes, which reads it at its
   *  next break between two steps. */
  inbox?: Inbox;
  chat: Chat;
  text: string;
  folder: string;
  allow: CodeAllow;
  found: { provider: Provider; model: string };
  signal: AbortSignal;
  send: (ev: ChatEvent) => void;
  save: () => void;
  parts: Part[];
  grow: (type: "text" | "thinking", delta: string) => void;
  /** Deep research is on for this message: the model looks at the folder, then has it researched on the web (research.ts). */
  research?: (question: string, context: string) => Promise<string>;
}

/** What's kept of a command's output or an edit's text. */
const CUT = 20_000;
export const cut = (s: string, n = CUT) =>
  s.length > n ? `${s.slice(0, n)}\n… (${(s.length - n).toLocaleString()} more characters)` : s;
export const short = (s: string, n = 80) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};
/** The tools of code/mcp.ts as the harness names them (the server is given to it as "archmarshal"). */
export const OURS = "mcp__archmarshal__";
export const isShell = (tool: string) => tool === "Bash" || tool === "PowerShell";
