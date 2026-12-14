// An app as the chat uses it, whether it was added by its address and speaks the app protocol (registry.ts) or is
// part of the portal itself (mail.ts): tools the model can call, and what they show in the chat.
import type { ToolContext, ToolResult } from "../../shared/protocol";
import type { AppEntry, Made, Picture, Provider } from "../../shared/types";

export interface RunContext extends ToolContext {
  signal: AbortSignal;
  /** A line under the tool while it runs ("Checking the roads…"). */
  status: (text: string) => void;
  /** Asks the person for their OK in the chat and waits for it (a turn of a plain chat; server/own/tools.ts). */
  ask?: (question: string) => Promise<boolean>;
}
export interface LiveTool {
  /** As the model sees it: "<app id>_<tool>". */
  name: string;
  label: string;
  description: string;
  parameters: object;
  /** Only for buttons on cards, never offered to the model. */
  hidden: boolean;
  /** Only named to the model, which looks it up when it needs it (conversation mode: talk.ts, tuck). */
  listed?: boolean;
  /** What conversation mode says aloud when the model calls it without a word first (unset: the label). */
  saying?: string | ((args: Record<string, unknown>) => string);
  run: (args: Record<string, unknown>, ctx: RunContext) => Promise<ToolResult & { made?: Made; pictures?: Picture[] }>;
}
export interface LiveApp {
  id: string;
  name: string;
  description: string;
  icon: string;
  /** A line or two for the model on when to use this app's tools. */
  guide: string;
  builtIn: boolean;
  /** Where its server answers ("" for one that's part of the portal). */
  url: string;
  /** The path of its page, when it has one to show. */
  page: string;
  version: string;
  enabled: boolean;
  /** It can be used right now; `problem` says why not. */
  running: boolean;
  problem: string;
  wants: ("models" | "gmail" | "drive" | "cloud")[];
  /** It can restart itself when asked (the Restart button). */
  restart: boolean;
  /** Things to ask, offered under the message box of a new chat. */
  examples: string[];
  grants: AppEntry["grants"];
  /** How the app says it was started (its manifest). */
  launch?: { cwd: string; command: string };
  /** Which models may use its tools (unset: any). Mail is only for models on this computer, unless allowed. */
  offeredTo?: (provider: Provider) => boolean;
  tools: LiveTool[];
}
