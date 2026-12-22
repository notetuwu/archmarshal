// Settings and what they hold: keys, servers, providers, sources of models, added apps, Google's state.
import type { Theme } from "../theme";
import type { ModelPlace, ServerKind } from "../network";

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

/** Where a model is asked: resolved from the settings for each request (server/ai/). */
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
    autoStart: { ollama: boolean; strata: boolean; basalt: boolean };
    /** Basalt: its address on this computer, the engine's folder ("": not set up), a model pack or a folder of packs,
     *  the pack run last, the context it's started with in tokens, the RAM its experts may take in GiB (0: what it
     *  picks), and the minutes unused after which its model is stopped (0: never). */
    basaltUrl: string;
    basaltDir: string;
    basaltPacks: string;
    basaltLast: string;
    basaltCtx: number;
    basaltRam: number;
    /** Whether it reads pictures, how long it thinks (in chats, in code mode; "off" isn't one of its levels) and the
     *  most tokens one answer's thinking may take (0: no limit). */
    basaltVision: boolean;
    basaltEffort: StrataEffort;
    basaltCodeEffort: StrataEffort;
    basaltThinkLimit: number;
    basaltIdle: number;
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
    /** Claude Code's context (tokens): near it, it sums the session up (0: as Claude Code has it for the model). */
    claudeWindow: number;
    /** Added to what the assistant is told about itself. */
    instructions: string;
    /** The Google Cloud project the Gemini key is in, for reading its exact limits ("": the sign-in ID's own project). */
    geminiProject: string;
  };
  apps: AppEntry[];
  /** Game mode (server/games/): models leave the graphics card while a game runs. `extra`: programs that count as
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
  side: SideSettings;
}

/** What shows when Archmarshal is opened on its bare address (Settings → Start page; src/start.ts): a new chat,
 *  where this browser left off, a project, or an app (by id; "mail" for Mail). An address that names a place, and a
 *  reload, come first. */
export interface StartSettings {
  show: "new" | "last" | "project" | "app";
  project: string;
  app: string;
}

/** A part of the left bar that can be hidden. */
export type SidePart = "newChat" | "search" | "projects" | "chats" | "terminals" | "apps" | "games";
/** What the person sees of Archmarshal: with `ai` off there are no chats, projects, models or voice anywhere, and no
 *  model is started by itself. `hide`: the left bar's parts that aren't shown; `asked`: the first start's questions
 *  were answered; `icons`: the icons picked for apps, by the app's id (a name of src/icons.tsx, or "pic:<file>"). */
export interface SideSettings {
  ai: boolean;
  hide: SidePart[];
  asked: boolean;
  icons: Record<string, string>;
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
