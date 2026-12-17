// What a tool of Archmarshal's own is, what it's called with and what it answers (see index.ts).
import type { Made, Picture } from "../../../shared/types";
import { Refused as OwnRefused } from "../where";

export type Kind = "chat" | "code" | "talk";
export type ChatAllow = "ask" | "edits" | "all";
export type Risk = "reads" | "changes Archmarshal" | "changes the computer";
export interface OwnContext {
  chatId: string;
  kind: Kind;
  /** How much a plain chat or the conversation may do in the terminals unasked (Auto, Bypass; unset: nothing). */ allow?: ChatAllow;
  /** The turn is the person's (in conversation mode: not news of a task). */ byPerson: boolean;
  /** The model answering in a plain chat or the conversation (its id), and whether it runs on this computer. */ model?: {
    id: string;
    local: boolean;
  };
  signal?: AbortSignal;
}
export interface OwnResult {
  text: string;
  made?: Made;
  /** Pictures for the model to look at (screen.ts): chat.ts sends them after the answer. */ pictures?: Picture[];
}
/** What a tool that changes something would do: `ask`, the question as the person reads it ("Make the folder C:\…
 *  and a project "invoices" on it?"), and `go`, which does it (checking again first). */
export interface Proposal {
  ask: string;
  go: () => Promise<OwnResult>;
  /** The least mode that does it unasked ("edits": Auto, "all": Bypass). Unset: asked in every mode. */ free?:
    "edits" | "all";
}
export interface OwnTool {
  /** As the model sees it (lowercase, "_"; in code mode after mcp__archmarshal__). */
  name: string;
  /** What a step of it says: before it's allowed, while it runs, once done ("Make a project", "Making a project"…). */
  label: [string, string, string];
  /** What it's about, after the label in a step ("invoices"), from what it was called with. */
  about?: (args: Record<string, unknown>) => string;
  /** What conversation mode says aloud when the conductor calls it without a word first ("Opening Finance."); unset:
   *  the label while it runs ("Looking at the projects."). */
  saying?: (args: Record<string, unknown>) => string;
  description: string;
  /** Its arguments, as a JSON Schema object. */
  parameters: object;
  kinds: Kind[];
  risk: Risk;
  /** A tool that "reads" answers; one that changes something answers a Proposal (or an answer, when there's nothing
   *  to do). Throws OwnRefused with what the model should know when it can't. */
  run: (args: Record<string, unknown>, ctx: OwnContext) => Promise<OwnResult | Proposal>;
}
/** A tool's answer that says it couldn't, and why (the model reads it and goes on). One class with where.ts's, so a
 *  group's file needs nothing of this one but its types. */
export { OwnRefused };
