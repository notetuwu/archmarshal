// Which tools a chat is given: the models list, deep research, the browser's, the loop's, and Archmarshal's own.
import type { Chat } from "../../../shared/types";
import { ownMcpTools } from "../../own/tools";
import { unaskedChatTools } from "../../own/chats";
import { BROWSER_TOOLS } from "./browser-tools";
import { str } from "./common";

// (The chats' own tools, chats_list, chat_read, chat_send, chat_start, are Archmarshal's own now: own/chats.ts.)
export const TOOLS = [
  {
    name: "models_list",
    description:
      "The models a new chat can be started with: id, name, whether it runs on this computer (free, private, slower) and whether it can code (only those can be used for chat_start in a project).",
    inputSchema: { type: "object", properties: {} },
  },
];

export const RESEARCH_TOOL = {
  name: "deep_research",
  description:
    "Has a question researched on the web: several searches, the best pages read, notes taken from each. Takes minutes and answers with the notes, numbered by source. Only for this message, and once. Look at the project first, so that the context says what matters.",
  inputSchema: {
    type: "object",
    properties: {
      question: str("The question to research, complete: it's all the researcher knows besides the context."),
      context: str(
        "What of the project bears on it, in a few sentences: what it is, languages, libraries and their versions, how it does this now, what the limits are. No secrets, keys, or names of people or customers.",
      ),
    },
    required: ["question", "context"],
  },
};
// Keep going (shared/loop.ts): what the builder says to the loop instead of to the person.
export const LOOP_TOOLS = [
  {
    name: "loop_note",
    description:
      'Writes down something for the person to read later, instead of asking them (nobody is there to answer). kind "assumption": you had to decide something yourself; say what and why. kind "question": something only they can answer; it is shown to them at the end. Then go on with the work. Example: {"kind": "assumption", "text": "Prices are in euros: the sample data uses €."}.',
    inputSchema: {
      type: "object",
      properties: { kind: { type: "string", enum: ["assumption", "question"] }, text: str("One or two sentences.") },
      required: ["kind", "text"],
    },
  },
  {
    name: "loop_item",
    description:
      'Says that an item of the checklist is met (or not met after all), with what shows it: a test\'s name, a picture\'s name, what the console says. Call it when you have checked the item, not when you have only written the code. Your word doesn\'t close the item: the checks and the judge decide after the round. Example: {"id": "3", "done": true, "evidence": "Picture r2-1.png shows the list with three items; npm test passes (list.test.js)."}.',
    inputSchema: {
      type: "object",
      properties: {
        id: str("The item's id, as in the checklist."),
        done: { type: "boolean", description: "true: met. false: not met (yet, or any more)." },
        evidence: str("What shows it, in a sentence."),
      },
      required: ["id", "done", "evidence"],
    },
  },
  {
    name: "loop_done",
    description:
      'Says that you believe every item of the checklist is met. Call it only after you have run and looked at what you built. Then end your turn: the checks and the judge look next, and you are told what they found. Example: {"summary": "All 8 items met: the list, adding and removing work, tests pass, no console errors."}.',
    inputSchema: {
      type: "object",
      properties: { summary: str("What was built and what shows that it's done, in a sentence or two.") },
      required: ["summary"],
    },
  },
];
/** The tools one chat is given. */
/** (And Archmarshal's own, own/tools.ts: its projects and chats, for every code chat; one that keeps going, where nobody
 *  is there to be asked, only gets the chats' tools that do its own work without asking.) */
export const ownFor = (chat: Chat | null) =>
  chat?.loop ? ownMcpTools().filter((t) => unaskedChatTools.includes(t.name)) : ownMcpTools();
// (A name Archmarshal's own tools have too, models_list, is theirs: it isn't listed twice. A chat that keeps going
// gets only its own few of those, so there the one here stays.)
export const toolsOf = (chat: Chat | null) => {
  const own = ownFor(chat),
    has = new Set(own.map((t) => t.name));
  return [
    ...(chat?.project ? TOOLS.filter((t) => !has.has(t.name)) : []),
    ...BROWSER_TOOLS,
    ...(chat?.loop ? LOOP_TOOLS : []),
    ...own,
  ];
};
