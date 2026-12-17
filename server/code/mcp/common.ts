// What the MCP server's parts share: one run of a chat (its token's), a picture, a tool's answer, the refusal a model
// reads, and the schema helper for a string argument.

/** One run of a chat. */
export interface Token {
  chatId: string;
  stop: AbortController;
  /** Pictures can't go to this run's model inside a tool's answer: they're handed to this instead (see `mcpFor`). */ apart?: (
    p: Picture,
  ) => void;
  /** Deep research is on for this run's message (research.ts). */ research?: Research;
}
export type Research = (question: string, context: string) => Promise<string>;
/** A picture the browser took, as it is given to a model. */
export interface Picture {
  name: string;
  data: string;
  type: string;
}

export type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
/** A tool's answer that says it couldn't (the model reads it and goes on). */
export class Refused extends Error {}

export const str = (description: string) => ({ type: "string", description });
