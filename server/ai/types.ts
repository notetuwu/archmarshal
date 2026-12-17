// The shapes a call to a model takes and gives back, shared by every kind of server (Ollama, OpenAI's API, Claude).
import type { ModelMessage, Provider, StrataEffort } from "../../shared/types";

export interface ToolDef {
  name: string;
  description: string;
  parameters: object;
}
export interface Answer {
  text: string;
  toolCalls: { id: string; name: string; args: Record<string, unknown> }[];
}
export interface Ask {
  provider: Provider;
  model: string;
  messages: ModelMessage[];
  tools: ToolDef[];
  signal: AbortSignal;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
  /** The model is told not to think (conversation mode's "Let it think" off). A server that can't switch it off is
   *  left as it is; the caller then leaves the thinking out of the answer. */
  noThink?: boolean;
  /** How much it thinks, when that isn't the settings' level (a conversation that has thinking on while it's off for chats). */
  level?: StrataEffort;
  /** At most this many tokens written (reading a conversation in ahead of time writes one). */
  most?: number;
}

/** The model can't call tools: the caller asks again without them. */
export class NoToolsError extends Error {}
