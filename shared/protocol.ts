// The app protocol, version 1: what an app speaks so the portal can use it. Everything is plain HTTP and JSON on
// the app's own server; nothing here is specific to any one app. docs/apps.md explains it with an example.
//
//   GET  <app>/api/portal/manifest            who the app is, its tools, what it would like from the portal
//   POST <app>/api/portal/tools/<tool name>   run a tool: { args, context } in, a ToolResult out (or lines of
//                                              progress and then the result, see ToolLine)
//
// The portal reaches an app's server with two headers added, x-portal-url and x-portal-token: with them the app can
// ask the portal for what it was granted (GET <portal>/api/share/ai). When the app has a page, the portal shows it
// in a frame through itself, with `window.__PORTAL__` set and its colours as CSS variables (see Injected).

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

export interface Launch { cwd: string; command: string }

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
  model?: { kind: "ollama" | "openai-compatible" | "gemini" | "anthropic" | "openai" | "openrouter" | "claude-code"; baseUrl: string; name: string; local: boolean };
  /** True when a button on a card called it (an Action "call") rather than the model. */
  byPerson?: boolean;
}

export interface ToolResult {
  /** What the model is told. Say here if a card was shown, so it doesn't repeat the card's contents. */
  text: string;
  /** What the person sees in the chat. For a button's call (Action "call"): replaces the card the button was on. */
  card?: Card;
  /** Show the app's page now, with this handed to it (see "portal-open" in Injected). For a button's call only. */
  open?: unknown;
}
/** A tool may answer with one JSON object (a ToolResult), or with "application/x-ndjson": one of these per line. */
export type ToolLine = { type: "status"; text: string } | ({ type: "result" } & ToolResult) | { type: "error"; error: string };

// ---- Cards: described as data, drawn by the portal in the person's theme ------------------------------------------------

export interface Card {
  /** The small line above the title ("Route", "Money"); the app's name goes before it by itself. */
  kicker?: string;
  /** A name (a person, a sender) drawn as a round badge with its initials beside the title. */
  avatar?: string;
  title: string;
  text?: string;
  chips?: Chip[];
  /** Big numbers side by side. */
  stats?: { label: string; value: string; note?: string; tone?: Tone }[];
  /** Amounts as bars (the longest is the largest value). */
  bars?: { label: string; value: number; text: string }[];
  map?: CardMap;
  /** A list. More than `rowsShown` (default 8): the rest fold away behind "Show all". */
  rows?: Row[];
  rowsShown?: number;
  /** A longer text in a box that scrolls (an email, a document). */
  body?: string;
  /** A quiet line at the bottom, left of the buttons. */
  note?: string;
  /** How it stands, after something was done ("Applied"). */
  status?: Chip;
  actions?: Action[];
}
export type Tone = "ok" | "warn";
export interface Chip { text: string; tone?: Tone }
export interface Row {
  /** A number or letter in a circle before the row ("1", "S"). */
  badge?: string;
  /** In place of a badge: a name (a person, a sender) drawn as a round badge with its initials. */
  avatar?: string;
  title: string;
  /** A web address (http or https) the title links to; it opens in a new tab. */
  link?: string;
  /** The title in normal weight, for a row that needs less attention than the others (a read email among unread). */
  quiet?: boolean;
  /** Right-aligned next to the title (a date, an amount). */
  right?: string;
  /** A second line as readable as the title (an email's subject under its sender); `lines` are greyer. */
  sub?: string;
  lines?: string[];
  chips?: Chip[];
  actions?: Action[];
}
export interface CardMap {
  points: { lat: number; lng: number; label?: string; /** "pin": a numbered pin (`n`); "start": a ring; "dot": a small dot. */ kind?: "pin" | "start" | "dot"; n?: number }[];
  lines?: { points: [number, number][]; dashed?: boolean; /** Thinner and greyer (a side trip). */ quiet?: boolean }[];
}

/** A button, on a card or on one of its rows. */
export type Action = { label: string; primary?: boolean } & (
  /** Show the app's page, with `target` handed to it ("portal-open" in Injected). */
  | { do: "open"; target?: unknown }
  /** Pin something as what the chat is about: `label` shows above the message box, `value` comes back in every tool
   *  call's context.focus. */
  | { do: "ask"; focus: { label: string; value: unknown } }
  /** Call one of the app's tools directly, without the model (Apply, Accept). Its result's card replaces this one. */
  | { do: "call"; tool: string; args?: Record<string, unknown>; confirm?: string }
  /** Download from the app: a path on its server. */
  | { do: "download"; path: string }
  /** Send this as the person's next message. */
  | { do: "say"; text: string }
);

// ---- The app's page inside the portal ----------------------------------------------------------------------------------

/** What the portal puts into an app's page when it shows it (and into nothing else: opened at its own address the app
 *  never sees it): `window.__PORTAL__`, and a <style id="portal-theme"> that sets the CSS variables below on :root.
 *
 *  Messages to the page (window "message" events from the parent):
 *    { type: "portal-theme", css, scheme }   the look changed: put `css` into #portal-theme
 *    { type: "portal-open", target }          show this (the `target` of an "open" action or a tool's `open`)
 *    { type: "portal-refresh" }               the app's data was changed from the chat: read it again
 *  Messages from the page (parent.postMessage):
 *    { type: "portal-app-ready" }             the page is up (the portal then sends the theme and any pending target)
 *    { type: "portal-open-settings" }         show the portal's settings (where the app's own model settings would be) */
export interface Injected { name: string; scheme: "light" | "dark"; /** What the person granted this app. */ grants: { models: boolean; gmail: boolean; drive: boolean; cloud: boolean } }
export const THEME_VARS = ["--bg", "--sidebar", "--panel", "--field", "--ink", "--muted", "--line", "--line-strong", "--hover", "--accent", "--accent-ink", "--accent-soft", "--ok", "--ok-soft", "--warn", "--focus", "--shadow", "--shadow-pop", "--radius", "--radius-lg", "--radius-box", "--control-h", "--pad", "--font", "--font-size"];

/** Icon names a manifest can use. */
export const ICONS = ["map", "mail", "wallet", "file", "folder", "calendar", "image", "music", "book", "chart", "home", "cart", "heart", "code", "bot", "globe", "camera", "clock", "users", "box"];

/** A manifest as read from an app, with anything missing or odd dropped (null: not a manifest). */
export function cleanManifest(m: any): Manifest | null {
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  if (!m || typeof m !== "object" || Number(m.protocol) !== PROTOCOL || !/^[a-z][a-z0-9_]{0,23}$/.test(str(m.id, 30)) || !str(m.name, 40)) return null;
  const tools: ToolSpec[] = (Array.isArray(m.tools) ? m.tools : []).filter((t: any) => /^[a-z][a-z0-9_]{0,39}$/.test(str(t?.name, 50)) && str(t?.description, 2000)).slice(0, 40)
    .map((t: any) => ({ name: str(t.name, 50), description: str(t.description, 2000), ...(str(t.label, 60) ? { label: str(t.label, 60) } : {}), parameters: t.parameters && typeof t.parameters === "object" ? t.parameters : { type: "object", properties: {} }, ...(t.hidden === true ? { hidden: true } : {}) }));
  return {
    protocol: 1, id: str(m.id, 30), name: str(m.name, 40), description: str(m.description, 300), tools,
    ...(str(m.version, 30) ? { version: str(m.version, 30) } : {}), ...(str(m.icon, 20) ? { icon: str(m.icon, 20) } : {}),
    ...(/^\/[^\s]*$/.test(str(m.page, 200)) ? { page: str(m.page, 200) } : {}), ...(str(m.guide, 1500) ? { guide: str(m.guide, 1500) } : {}),
    examples: (Array.isArray(m.examples) ? m.examples : []).map((e: unknown) => str(e, 200)).filter(Boolean).slice(0, 4),
    wants: (Array.isArray(m.wants) ? m.wants : []).filter((w: unknown) => w === "models" || w === "gmail" || w === "drive" || w === "cloud"),
    ...(m.restart === true ? { restart: true } : {}),
    ...(str(m.launch?.command, 1000) && str(m.launch?.cwd, 500) ? { launch: { cwd: str(m.launch.cwd, 500), command: str(m.launch.command, 1000) } } : {}),
  };
}
