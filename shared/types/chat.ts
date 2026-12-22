// Chats, their messages and the events a running turn sends.
import type { Card } from "../protocol";
import type { CodeState, CodeStep } from "../code";
import type { ChatPlace, FromChat } from "../projects";
import type { LoopState } from "../loop";
import type { ContextUse, Focus, GoPlace, Part, Picture, Research } from "./parts";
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
  /** Why its turn ended without an answer (an error, or the model just stopped), said under it. */ error?: string;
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
   *  said, so what the model has read stays the same from turn to turn (server/chat/). */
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
  /** One of Archmarshal's own tools changed a setting the person allowed (server/own/settings/): one the browser
   *  keeps is set by the page (src/ownSettings.ts), by its id in shared/own-settings/; `server`: it's kept on the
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
