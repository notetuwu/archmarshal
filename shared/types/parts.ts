// The parts of a chat's message: what it's about, how full the context is, what was made, sources and pictures.
import type { Card } from "../protocol";
import type { CodeStep } from "../code";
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
  /** "asking": one of Archmarshal's own tools (server/own/tools/) waits for the person's OK, `ask` saying for what;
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

/** Something one of Archmarshal's own tools made in a chat (server/own/tools/): the chat shows it as a card that
 *  opens it. */
export type Made =
  | { kind: "project"; id: string; name: string; folder: string }
  /** A chat one of them started (server/own/chats/), `project` the one it's in. */
  | { kind: "chat"; id: string; name: string; project?: string };

/** A place in Archmarshal a chat takes the person to when they ask (server/own/chats/, go_to): the page that shows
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
 *  (server/chat/, whereLine): a chat (`id`, `name` its title; no id: a new chat), a project (`id`, `name`; `chat` the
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
