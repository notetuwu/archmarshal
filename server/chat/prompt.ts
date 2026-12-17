// What a turn tells the model: the instructions, the history it's sent, and the limits of a turn.
import type { Chat, ModelMessage } from "../../shared/types";
import type { LiveApp } from "../apps/app";
import { talkSystem, type TalkTurn } from "../talk";
import { ownGuide } from "../own/tools";
import { readSettings } from "../store";

/** Rounds of tool calls in one turn. The last one is asked without tools, so the turn always ends with an answer
 *  (at 6, with no last answer, a chat that searched or waited on a command just went quiet). */
export const MAX_ROUNDS = 30;
export const LAST_ROUND_NOTE =
  "\n\nYou have used all the steps this turn allows: no more tools now. Answer the user: say what you did, what you found, and what is left to do, so they can tell you to go on.";
/** How many looks at the screen the model keeps in mind before the earlier ones are taken out. */
export const MOST_SCREENS = 6;
/** After this long without a word from a model on another computer, the trail says it is loading there. */
export const LOADING_AFTER_MS = 3000;

export function systemPrompt(apps: LiveApp[]) {
  const s = readSettings();
  return [
    `You are ${s.theme.brand}, a personal assistant that runs on the user's own computer and works with their apps. Today is ${new Date().toISOString().slice(0, 10)}.`,
    apps.length
      ? `You can use tools from these apps:\n${apps.map((a) => `- ${a.name}: ${a.guide || a.description}`).join("\n")}\nUse a tool when the request is about an app's data or needs it to do something; answer directly otherwise. A tool's result is often shown to the user as a card: then don't repeat its contents, add a short comment and what they can do next. Never invent what a tool would have returned. When the user asks to see something (\"open finance and show October\"), do it directly: go_to opens an app, and an app's own tool can show its page at what was asked for.`
      : "No app tools are available in this conversation: answer from what you know, and say so when something would need an app.",
    "Be brief and plain. Use Markdown where it helps.",
    // How code is shown: a block is drawn with its language and line numbers; a long one, or one with a file name,
    // opens beside the chat, where an HTML page can be previewed and files that link to each other work together.
    'Code goes in fenced blocks with the language. When a block is a whole file, put the file\'s name after the language on the fence line (```html index.html), and write the complete file, not an excerpt. For something made of several files (a website with several pages, a page with its stylesheet and script), write one block per file and link them by their relative names (href="menu.html", href="style.css"): the user can open each beside the chat and click through the pages in a preview. Make one file when that\'s all the request needs.',
    // Changing a file written earlier in the chat: an edit block, which the page applies to the file (and to its preview).
    "To change a file you wrote earlier in this chat, don't write it all again: write an edit block. Its fence line is ```edit and the file's name, and it holds one or more sections, each exactly:\n<<<<<<< SEARCH\n(a few lines exactly as they are in the file now, enough to be found only once)\n=======\n(the lines to put in their place)\n>>>>>>> REPLACE\nThe change shows in the user's preview at once. Copy the SEARCH lines character for character from the file's latest state. Write the whole file again (a normal block with its name) only when most of it changes.",
    s.ai.instructions,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The instructions of a turn. They stay the same from turn to turn (what changes goes with the message, `note`): a
 *  model on this computer reads everything again from the first place that changed. */
export const systemFor = (
  chat: Chat,
  talk: TalkTurn | undefined,
  o: { apps: LiveApp[]; usable: LiveApp[]; kept: string },
  about: string,
) =>
  (talk
    ? `${talkSystem(chat, talk, talk.just ? [] : o.usable)}${talk.just ? "" : `\n\n${ownGuide("talk")} Tools named here or by an app that you don't have directly are in the list of tools_show.`}`
    : systemPrompt(o.apps) + about) +
  (talk?.just ? "" : o.kept) +
  (chat.summary
    ? `\n\nEarlier in this conversation (summarized, the messages themselves are no longer shown to you):\n${chat.summary}`
    : "");
export const historyFor = (chat: Chat): ModelMessage[] =>
  chat.history
    .slice(chat.summarized || 0)
    .map(({ note, ...m }) => (note ? { ...m, content: `${m.content}\n\n${note}` } : m));

/** A conversation has its own switch: on, it thinks a little even where chats don't. */
export const talkLevel = (talk?: TalkTurn) =>
  talk && talk.think !== false && readSettings().ai.strataEffort === "off" ? { level: "low" as const } : {};
