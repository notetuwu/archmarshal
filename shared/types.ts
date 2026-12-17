// Types used by both the server and the page. (What apps speak is in protocol.ts.)
import type { Card, Manifest } from "./protocol";
import type { Theme } from "./theme";
import type { CodeState, CodeStep } from "./code";
import type { ChatPlace, FromChat } from "./projects";
import type { LoopState } from "./loop";
import type { ModelPlace, ServerKind } from "./network";

/** The services reached with an API key (the same four the trip planner knows). */
export type CloudId = "gemini" | "anthropic" | "openai" | "openrouter";
export const CLOUD_IDS: CloudId[] = ["gemini", "anthropic", "openai", "openrouter"];
/** How hard Strata's model thinks (strata launch --effort). */
export type StrataEffort = "off" | "low" | "high" | "xhigh";
export const STRATA_EFFORTS: StrataEffort[] = ["off", "low", "high", "xhigh"];

/** One more server that speaks the OpenAI chat API, added by hand (another computer, an unusual port, a gateway). */
export interface Server {
  id: string;
  name: string;
  baseUrl: string;
  /** Kept on the server; the page only learns whether one is set. */ apiKey?: string;
  /** What it speaks (none: the OpenAI chat API, as every server added before there was a choice). */ kind?: ServerKind;
  /** The person says it's a computer of their own (true) or not (false), where the address doesn't show it; none: the
   *  address decides (shared/network.ts). */ own?: boolean;
}
export type ServerView = Omit<Server, "apiKey"> & { keyHint: string };
/** A key as the page sees it: whether it's set, and its last characters. */
export interface KeyView {
  set: boolean;
  hint: string;
}

/** Where a model is asked: resolved from the settings for each request (server/ai.ts). */
export interface Provider {
  id: string;
  /** "claude": Claude Code on this computer (the person's Claude plan, no key). */ kind:
    "ollama" | "openai" | "claude";
  name: string;
  baseUrl: string;
  apiKey?: string;
  /** On this computer: it may be started here, shares this graphics card, answers one request at a time. */ local: boolean;
  /** Where it is (shared/network.ts): "network" is another computer of the person's, never started from here. */ place: ModelPlace;
  cloud?: CloudId;
}

/** GET /api/models: one entry per place models can come from, found or not. */
export interface Source {
  id: string;
  name: string;
  group: "local" | "cloud" | "server" | "network";
  url: string;
  models: number;
  /** Why there are none ("not running", a rejected key, "not answering"). */ note: string;
  /** A computer on the network that didn't answer in time this once: its models are the ones it listed last. */ stale?: boolean;
  /** How long it took to list its models, in milliseconds (computers on the network). */ ms?: number;
}

/** An app added to the portal: where it runs, and what the person lets it have (asked for in its manifest). */
export interface AppEntry {
  /** Where its server answers. The app runs on its own; the portal only talks to it. */
  url: string;
  enabled: boolean;
  /** "models": it gets the portal's API keys and local model servers. "gmail": it may read the connected Gmail
   *  accounts. "drive": it may use the Google Drive of the account connected with Drive. */
  grants: {
    models: boolean;
    gmail: boolean;
    drive: boolean;
    /** It may read (not change) the Google Cloud projects of the account connected with that. */ cloud: boolean;
  };
  /** How the portal starts the app when it isn't running: a command, run hidden in a folder. uto: with the portal. */
  start?: { cwd: string; command: string; auto: boolean };
}

export interface Settings {
  ai: {
    /** Ollama's address. */
    ollamaUrl: string;
    /** Strata's address (it serves one model at a time, over the OpenAI chat API). */
    strataUrl: string;
    /** The model Strata ran last, as "family/size" ("": none yet). It's the one started by itself. */
    strataModel: string;
    /** The context a Strata model is started with, in tokens (Settings → Local models → Strata). */
    strataCtx: number;
    /** How hard Strata's model thinks before it answers (strata launch --effort; Qwen4-35B-A3B's own levels). Less
     *  thinking makes a code chat go round fewer times on each step. Used when a model is next started. */
    strataEffort: StrataEffort;
    /** The same for chats in code mode, which do longer work ("off" isn't one of theirs: it counts as "low"). */
    codeEffort: StrataEffort;
    /** Strata's model is stopped after this many minutes in which nobody asked it anything (0: never; it stays
     *  loaded until it's stopped by hand). Settings offers 15, 60 and 240. */
    strataIdle: number;
    /** How fast Strata may download a model, in MB a second (0: as fast as it can). Applied as it downloads, also to a
     *  download under way (server/strata-net.ts). */
    strataRate: number;
    /** Which of the two are started by themselves when they're installed and not running: with the portal (Ollama
     *  also when its settings are opened). Strata starts the model it ran last. */
    autoStart: { ollama: boolean; strata: boolean };
    /** Also look for other local model servers on their usual ports (LM Studio, llama.cpp, Jan…). */
    findLocal: boolean;
    servers: Server[];
    keys: Partial<Record<CloudId, string>>;
    /** "<provider id>::<model>" */
    defaultModel: string;
    /** How many helpers a model on this computer may have at work at once in code mode (1: one after another, what a
     *  server that answers one request at a time can do; more needs the memory, and a server set to answer several). */
    localHelpers: number;
    /** Context size asked of Ollama (tokens). */
    numCtx: number;
    /** Added to what the assistant is told about itself. */
    instructions: string;
    /** The Google Cloud project the Gemini key is in, for reading its exact limits ("": the sign-in ID's own project). */
    geminiProject: string;
  };
  apps: AppEntry[];
  /** Game mode (server/games.ts): models leave the graphics card while a game runs. `extra`: programs that count as
   *  games (a full path, or a program's name); `not`: ones that never do; `stop`: an answer being written is stopped
   *  for a game, not let finish. */
  games: { on: boolean; stop: boolean; extra: string[]; not: string[] };
  /** Mail in the chat: only models on this computer get to read it, unless this says otherwise. */
  mail: {
    cloud: boolean;
    /** The signature under new emails, by the account they're sent from. */ signatures: Record<string, string>;
  };
  theme: Theme;
  start: StartSettings;
}

/** What shows when Archmarshal is opened on its bare address (Settings → Start page; src/start.ts): a new chat,
 *  where this browser left off, a project, or an app (by id; "mail" for Mail). An address that names a place, and a
 *  reload, come first. */
export interface StartSettings {
  show: "new" | "last" | "project" | "app";
  project: string;
  app: string;
}

/** GET /api/google: the Google sign-in ID in use (not its secret), the connected Gmail accounts, a sign-in under way. */
export interface GoogleStatus {
  clientId: string;
  accounts: {
    email: string;
    expired?: boolean;
    /** Connected before Mail could send: reading only, until connected again. */ readOnly?: boolean;
    /** Connected with Google Drive too. */ drive?: boolean;
    /** Connected with read-only access to its Google Cloud projects too. */ cloud?: boolean;
  }[];
  signingIn: boolean;
  signInError: string;
  mailToCloud: boolean;
  /** The account whose Drive apps use. */ driveEmail: string;
  /** The account whose Google Cloud projects apps may read. */ cloudEmail: string;
  signatures: Record<string, string>;
}
export type SettingsView = Omit<Settings, "ai"> & {
  ai: Omit<Settings["ai"], "servers" | "keys"> & { servers: ServerView[]; keys: Record<CloudId, KeyView> };
};

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  providerId: string;
  /** Runs on this computer. */
  local: boolean;
  /** Where it runs (shared/network.ts): this computer, another computer of the person's, or online. */
  place: ModelPlace;
  /** Says it can call tools (Ollama tells; unknown elsewhere). */
  tools?: boolean;
  /** Says it can look at pictures (Ollama tells; unknown elsewhere). */
  vision?: boolean;
  /** How its thinking can be set: to a level (Strata's), or only on and off (Ollama's that think). Unset: it can't be. */
  thinking?: "levels" | "onoff";
  /** It can drive code mode (the Claude Code harness is on this computer and can be pointed at this model). */
  code?: boolean;
  /** A Strata model: the one it serves now (`running`), or one that's installed and isn't running (`starts`: picking
   *  it starts Strata with it, in place of the one that runs). */
  running?: boolean;
  starts?: boolean;
}
export interface ModelList {
  models: ModelInfo[];
  sources: Source[];
}

/** An app as the page lists it: one that was added (by its address), or one that's part of the portal (mail). */
export interface AppInfo {
  /** The manifest's id; for an added app that doesn't answer, its address stands in. */
  id: string;
  name: string;
  description: string;
  icon: string;
  /** "" for one that's part of the portal. */
  url: string;
  builtIn: boolean;
  enabled: boolean;
  /** It answers with a manifest. `problem` says why not ("not running", "doesn't speak the app protocol"). */
  running: boolean;
  problem: string;
  version: string;
  /** Where the page embeds it (through the portal); "" for an app with no page of its own, only tools. */
  frameUrl: string;
  /** The address its server is reached at through the portal (for downloads from a card); "" for a built-in one. */
  proxy: string;
  tools: { name: string; description: string; hidden: boolean }[];
  wants: Manifest["wants"];
  examples: string[];
  /** It can restart itself when asked (the Restart button). */
  restart: boolean;
  grants: AppEntry["grants"];
  /** How the app says it was started (its manifest), to suggest as the way to start it. */
  launch?: { cwd: string; command: string };
}

/** What the chat is about for now (an "ask" button on a card): shown above the message box, and handed to that
 *  app's tools with every call. */
export interface Focus {
  app: string;
  label: string;
  value: unknown;
}

/** How full the model's context is with this chat: tokens it takes now, and how many it may take before the older
 *  messages are summarized. Rough (about three characters a token). */
export interface ContextUse {
  used: number;
  budget: number;
  /** What fills it, in the order to show it (the parts add up to about `used`); `of`: what a part is made of in turn
   *  (which memory files, which tools' results). */
  parts?: ContextPart[];
  /** All the model reads at once, where that's more than the budget (the rest is kept free for the summary). */
  window?: number;
  /** Counted by Claude Code itself (a chat in code mode) rather than estimated here. */
  harness?: true;
}
export interface ContextPart {
  name: string;
  tokens: number;
  of?: { name: string; tokens: number }[];
}

export type Part =
  | { type: "text"; text: string }
  /** The older messages were summarized here to make room (the summary is what the model keeps of them). */
  | { type: "summary"; text: string }
  | { type: "thinking"; text: string }
  /** "asking": one of Archmarshal's own tools (server/own/tools.ts) waits for the person's OK, `ask` saying for what;
   *  `made`: what it made, offered to open. */
  | {
      type: "tool";
      id: string;
      app: string;
      name: string;
      label: string;
      status: "running" | "asking" | "done" | "error";
      note?: string;
      card?: Card;
      ask?: string;
      made?: Made;
      /** The pictures it took of the person's screen (server/own/screen.ts), as the model got them. */ shots?: Picture[];
      /** In conversation mode: what's said aloud for it when the model wrote nothing before calling it ("Opening Finance."). */
      say?: string;
    }
  | Research
  /** Code mode: one thing the harness did in the folder (shared/code.ts). */
  | CodeStep
  /** A message of the person's that was picked up in the middle of this answer (sent while it was being written). */
  | { type: "queued"; id: string; text: string; images?: Picture[] };

/** Something one of Archmarshal's own tools made in a chat (server/own/tools.ts): the chat shows it as a card that
 *  opens it. */
export type Made =
  | { kind: "project"; id: string; name: string; folder: string }
  /** A chat one of them started (server/own/chats.ts), `project` the one it's in. */
  | { kind: "chat"; id: string; name: string; project?: string };

/** A place in Archmarshal a chat takes the person to when they ask (server/own/chats.ts, go_to): the page that shows
 *  that chat goes there (App.tsx). */
export type GoPlace =
  | { kind: "chat"; id: string }
  | { kind: "project"; id: string; chat?: string; file?: string }
  /** `target`: what the app's page is handed to show (a tool's `open`, as an "open" button hands it). */
  | { kind: "app"; id: string; target?: unknown }
  | { kind: "mail" }
  | { kind: "search"; query?: string }
  | { kind: "settings"; place: string; local?: string }
  | { kind: "terminal" }
  | { kind: "new-chat" };

/** Where the person is in Archmarshal, in the window a turn comes from (src/appViews.ts), told to the model as data
 *  (server/chat.ts, whereLine): a chat (`id`, `name` its title; no id: a new chat), a project (`id`, `name`; `chat` the
 *  one in front, id "" for its Overview; `file` open in it), an app (`id`, `name`), Mail, Search (`query`); with
 *  Settings open over it at a page (`settings`, its name) or the terminal drawer open. */
export interface Where {
  kind: "chat" | "project" | "app" | "mail" | "search";
  id?: string;
  name?: string;
  chat?: { id: string; title: string };
  file?: string;
  query?: string;
  settings?: string;
  terminal?: boolean;
}

/** A page deep research read and took notes from. `n` is its number in the report's citations ([3]). */
export interface WebSource {
  n: number;
  url: string;
  title: string;
  site: string;
  /** YYYY-MM-DD, when the page says. */ date?: string;
  /** The report cites it (known once it's written). */ cited?: boolean;
}
/** Deep research on a question (the switch in the message box): what was searched for, every page that was read and
 *  used (`sources`), and every page that was opened but gave nothing (`skipped`, with why). The report itself is the
 *  text part after it. */
export interface Research {
  type: "research";
  id: string;
  status: "running" | "done" | "error";
  /** What it's doing right now, or why it stopped. */
  note?: string;
  queries: string[];
  sources: WebSource[];
  skipped: { url: string; title: string; why: string }[];
}

/** A picture sent with a message: its type ("image/jpeg") and its bytes in base64. */
export interface Picture {
  type: string;
  data: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  text?: string;
  images?: Picture[];
  parts?: Part[];
  model?: string;
  at: number;
  /** A message another chat sent (chat_send / chat_start), not the person. */ from?: FromChat;
  /** An answer still being written (cleared when its turn ends). One left set when the server starts again was cut off
   *  by the server stopping: it's marked so in the chat. */ writing?: boolean;
  /** Cut off by the server stopping (or restarting) while it was written. */ cut?: boolean;
  /** Code mode: where this answer ended in the harness's session (its last message there), so the conversation can go
   *  on from here: a message before it sent anew, or the chat continued in a new one. */ resume?: {
    session: string;
    at: string;
  };
}

/** What the model is sent of the conversation, whichever provider answers. */
export interface ModelMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  /** What Archmarshal adds to the person's message for the model (where they are, how the tasks stand): kept as it was
   *  said, so what the model has read stays the same from turn to turn (server/chat.ts). */
  note?: string;
  images?: Picture[];
  toolCalls?: { id: string; name: string; args: Record<string, unknown> }[];
  toolCallId?: string;
  toolName?: string;
}

export interface Chat {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messages: ChatMessage[];
  history: ModelMessage[];
  /** Long chats: a summary of the first `summarized` entries of `history`, sent to the model instead of them. */
  summary?: string;
  summarized?: number;
  focus?: Focus | null;
  /** Code mode: the folder this chat works in, once it has (shared/code.ts). */
  code?: CodeState;
  /** The project this chat belongs to (shared/projects.ts), where it works, and its colour there (an index into the palette). */
  project?: string;
  place?: ChatPlace;
  color?: number;
  /** The chat that started this one (a master), when one did. */
  startedBy?: string;
  /** Keep going (shared/loop.ts): this chat's loop, when it has one. */
  loop?: LoopState;
  /** Quiet: the model is told to say only what's necessary, and the page folds what it says between its steps. */
  quiet?: boolean;
}
export interface ChatSummary {
  id: string;
  title: string;
  updatedAt: number;
  snippet?: string;
}

/** One line of the answer as it streams. */
export type ChatEvent =
  | { type: "chat"; id: string; title: string }
  | { type: "text"; delta: string }
  | { type: "thinking"; delta: string }
  | { type: "tool"; part: Extract<Part, { type: "tool" }> }
  | { type: "research"; part: Research }
  | { type: "code"; part: CodeStep }
  /** Code mode: how fast the model is writing right now, in tokens a second (0: it isn't, it waits for a step). */
  /** A message the person sent while the answer was being written, at the place the model picked it up (shared/projects.ts). */
  | { type: "queued"; id: string; text: string; images?: Picture[] }
  | {
      type: "rate";
      tokS: number;
      /** What the model server says it is at ("Reading the conversation", "Writing a Grep call"), when it says. */ doing?: string;
      /** Strata is far slower than it should be (it reads or writes a few tokens a second, its memory being moved over
       *  the bus): why, in a sentence, for the "may be stuck" hint with its restart button. */ slow?: string;
    }
  | { type: "notice"; text: string }
  /** The person asked the chat to take them somewhere (go_to): only live, to the page that follows this turn. */
  | { type: "go"; to: GoPlace }
  | { type: "summary"; text: string }
  /** One of Archmarshal's own tools changed a setting the person allowed (server/own/settings.ts): one the browser
   *  keeps is set by the page (src/ownSettings.ts), by its id in shared/own-settings.ts; `server`: it's kept on the
   *  server, and the page reads its settings again. "chat.model": the model this chat answers with from now on. */
  | { type: "setting"; id: string; value: unknown; server?: boolean }
  /** How full the context is by now, said while a turn in code mode works (after each of the model's answers). */
  | { type: "context"; context: ContextUse }
  | { type: "done"; context?: ContextUse }
  | { type: "error"; error: string };

/** A button pressed on a card: which card (the tool part it's on), and which of its buttons (on the card itself, or
 *  on one of its rows). The server looks the action up in the saved card, so only what the app put there can run. */
export interface ActionRef {
  chatId: string;
  partId: string;
  row?: number;
  index: number;
}
/** What pressing it led to. */
export interface ActionResult {
  card?: Card;
  open?: unknown;
  app: string;
}
