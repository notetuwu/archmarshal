// What an app says of itself (its manifest and tools), the views its page reports, and a tool call's context and result.
import type { Card } from "./cards";
export const PROTOCOL = 1;

export interface Manifest {
  protocol: 1;
  /** Short and stable: lowercase letters, digits and "_" (it prefixes the tool names the model sees). */
  id: string;
  name: string;
  description: string;
  version?: string;
  /** One of the icon names the portal knows (ICONS); anything else gets the plain app icon. */
  icon?: string;
  /** The path of the app's page to show in the portal ("/"); leave out for an app that only has tools. */
  page?: string;
  /** A line or two for the model: what the app is for and when to use which tool. */
  guide?: string;
  /** Up to four things to ask, offered under the message box of a new chat. */
  examples?: string[];
  tools?: ToolSpec[];
  /** The app can restart itself: it answers POST <app>/api/portal/restart by ending and starting again (answering
   *  first: { ok: true }, or an error). The portal then shows a Restart button for it. */
  restart?: boolean;
  /** How this copy of the app was started: a command, and the folder to run it in. With it the portal can offer to
   *  start the app when it isn't running (the person decides; nothing is run unasked). Only for an app on this computer. */
  launch?: Launch;
  /** What the app would like from the portal; the person grants each when adding the app. "models": the API keys and
   *  local model servers set up in the portal. "gmail": reading the connected Gmail accounts. "drive": using the
   *  Google Drive of the account connected with it, so the app needs no Google sign-in of its own. "cloud": reading
   *  (never changing) the Google Cloud projects of the account connected with that, e.g. for a Gemini key's exact limits. */
  wants?: ("models" | "gmail" | "drive" | "cloud")[];
}

export interface Launch {
  cwd: string;
  command: string;
}

export interface ToolSpec {
  /** Lowercase letters, digits and "_". The model sees it as "<app id>_<name>". */
  name: string;
  /** For the model: what it does and when to use it. */
  description: string;
  /** Shown while it runs ("Planning a route"). */
  label?: string;
  /** The arguments, as a JSON Schema object. */
  parameters?: object;
  /** Only for buttons on cards (Action "call"), never offered to the model: a step the person takes themselves, like
   *  applying a change. */
  hidden?: boolean;
  /** What the portal says aloud in conversation mode when the model calls this tool without a word of its own first
   *  ("Looking at your October transactions."): one short sentence. Leave it out and the `label` is said. */
  saying?: string;
}

/** What an app's page shows right now, as it tells the portal ({ type: "portal-view", view }): `title` names the view
 *  ("Transactions, October 2025"), `text` says in plain words what is on screen (600 characters at most), `items` are
 *  up to 20 things on screen the person may mean by "the second one" or "that one". The portal keeps the latest per app
 *  (in each window), sends it with every tool call to that app (ToolContext.view), and tells the model what is on screen
 *  in the app in front, as data. Cut to these sizes by the portal whatever the page sends. */
export interface PortalView {
  title: string;
  text: string;
  items?: { id: string; label: string }[];
}

/** A view as an app's page sent it, cut to what a view can be; null when it isn't one. */
export function cleanView(v: any): PortalView | null {
  const str = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/\s+/g, " ").trim().slice(0, max) : "");
  if (!v || typeof v !== "object") return null;
  const title = str(v.title, 120),
    text = str(v.text, 600);
  if (!title && !text) return null;
  const items = (Array.isArray(v.items) ? v.items : [])
    .slice(0, 20)
    .map((i: any) => ({ id: str(typeof i?.id === "number" ? String(i.id) : i?.id, 80), label: str(i?.label, 120) }))
    .filter((i: { id: string; label: string }) => i.id && i.label);
  return { title, text, ...(items.length ? { items } : {}) };
}

/** What the portal sends with a tool call, besides the arguments. */
export interface ToolContext {
  /** The chat it's called from (stable: an app may remember things per chat, such as the route it last showed). */
  chat: string;
  /** What the person picked to talk about, if it was something of this app (the `value` of an "ask" action). */
  focus?: unknown;
  /** The model answering in the chat, for apps that ask a model themselves with the portal's keys. `kind` says how
   *  it's reached: Ollama's own API, one of the four services (by its key), or any other server that speaks the
   *  OpenAI chat API ("openai-compatible": LM Studio, llama.cpp, a gateway), at `baseUrl`; or the Claude Code CLI on this computer
   *  ("claude-code": `name` is its own name for the model, "default", "opus"…; there's no address). */
  model?: {
    kind: "ollama" | "openai-compatible" | "gemini" | "anthropic" | "openai" | "openrouter" | "claude-code";
    baseUrl: string;
    name: string;
    local: boolean;
  };
  /** True when a button on a card called it (an Action "call") rather than the model. */
  byPerson?: boolean;
  /** What this app's page last said it shows in the window the chat is in (its `portal-view`), when it said anything. */
  view?: PortalView;
}

export interface ToolResult {
  /** What the model is told. Say here if a card was shown, so it doesn't repeat the card's contents. */
  text: string;
  /** What the person sees in the chat. For a button's call (Action "call"): replaces the card the button was on. */
  card?: Card;
  /** Show the app's page now, with this handed to it (see "portal-open" in Injected): after a button's call, and after
   *  the model's call in a turn that is the person's own message (never news of a task, a message from another chat, or
   *  a round of Keep going), in the window that follows that chat's turn. */
  open?: unknown;
}
/** A tool may answer with one JSON object (a ToolResult), or with "application/x-ndjson": one of these per line. */
export type ToolLine =
  { type: "status"; text: string } | ({ type: "result" } & ToolResult) | { type: "error"; error: string };
