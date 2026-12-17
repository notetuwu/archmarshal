// What a turn is asked with (TurnRequest), and what the parts of a running turn share (Turn).
import type { CodeAllow } from "../../shared/code";
import type { FromChat } from "../../shared/projects";
import type { Chat, ChatEvent, Focus, Part, Picture, Provider } from "../../shared/types";
import type { LiveApp, LiveTool } from "../apps/app";
import type { TalkTurn } from "../talk";
import type { ChatAllow } from "../own/tools";
import type { Screen } from "./screen";

export interface TurnRequest {
  chatId?: string;
  text: string;
  images: Picture[];
  model: string;
  tools: boolean;
  /** What the chat is about from now on ("Ask about this trip"); null: nothing in particular any more; unset: as it was. */
  focus?: Focus | null;
  /** Deep research: research the question on the web and answer with a report that cites every source. */
  research?: boolean;
  /** Code mode: the turn is run by the Claude Code harness in this folder (a chat that already works in a folder keeps
   *  it while it's there), allowed this much without asking. */
  code?: { folder: string; allow: CodeAllow };
  /** The message comes from another chat of the project (its chat_send or chat_start), not from the person: it's
   *  marked so in the chat, and the model is told who wrote it. */
  from?: FromChat;
  /** The turn is sent again because its answer never came (the page's Retry): the question and its empty or failed
   *  answer are replaced by this one, not added to. */
  retry?: boolean;
  /** The person's message at this place in the chat is sent anew, changed (the page's Edit): it and everything after it
   *  are replaced by this turn. */
  redo?: number;
  /** Conversation mode (server/talk/): answered by the conversation model, which hands the work to background tasks
   *  run by `talk.work`. */
  talk?: TalkTurn;
  /** How much a plain chat or the conversation may do in the terminals without asking (own/tools.ts). */
  allow?: ChatAllow;
  /** The settings this browser keeps, as the page has them now (shared/own-settings/ BROWSER_IDS): what
   *  settings_read answers for them (server/own/settings/). */
  browser?: Record<string, unknown>;
  /** What the window shows (the app in front, what the apps' pages show): for the model, and each tool call's view. */
  screen?: Screen;
}

/** What the parts of a running turn share (turn.ts makes it): the chat and its answer so far, the model, how to tell
 *  the page and save, and what the model is offered. `tools` is emptied when the turn must end with an answer. */
export interface Turn {
  req: TurnRequest;
  chat: Chat;
  found: { provider: Provider; model: string };
  signal: AbortSignal;
  send: (ev: ChatEvent) => void;
  save: () => void;
  /** The answer's parts so far. */
  parts: Part[];
  grow: (type: "text" | "thinking", delta: string) => void;
  takeQueued: () => boolean;
  /** Conversation mode, as the turn was asked (before news of a task was marked as such). */
  talk?: TalkTurn;
  noThink: boolean;
  everyApp: LiveApp[];
  usable: LiveApp[];
  kept: string;
  apps: LiveApp[];
  /** Tools only listed (tools_show), called through tools_use or by name. */
  listed: LiveTool[];
  tools: LiveTool[];
  /** How often each tool failed in this turn: a model that keeps trying the same thing is stopped. */
  failed: Map<string, number>;
}
