// Archmarshal's own tools, the chats' group: finding chats and reading them, starting one, sending one a message,
// stopping one, renaming one, bringing one into a project, and taking the person to a place in Archmarshal.
//
// These were three sets before, one per kind of chat: a project's code chats had chats_list, chat_read, chat_send and
// chat_start (code/mcp.ts), the conversation's conductor had tasks_list, tasks_read, tasks_tell and tasks_stop
// (talk.ts). They are one set now, for every kind, under the same names. What a chat does with its own work goes on
// without asking, as it did: a code chat starting a worker in its own project or messaging a chat of its project, and
// any chat messaging or stopping a chat it started itself (a worker, a conductor's task). Everything else that changes
// something is asked of the person first (tools/registry.ts, callOwn). Deleting a chat isn't offered to a model.
//
// go_to takes the person somewhere: only in a turn that is their own message (never news of a task, a message from
// another chat or a round of Keep going), once a turn, and only in the page that follows this chat's turn (runs.ts,
// toPage). A place that isn't there is answered as such, and nothing moves.
import type { OwnTool } from "../tools";
import { list, read } from "./find";
import { start } from "./start";
import { send, stop } from "./send";
import { rename, intoProject } from "./rename";
import { goTo } from "./go-to";

export const chatTools: OwnTool[] = [list, read, start, send, stop, rename, intoProject, goTo];

/** Which of them still work where nobody can be asked (a chat in Keep going): its own work only. */
export const unaskedChatTools = ["chats_list", "chat_read", "chat_send", "chat_start", "chat_stop"];

/** For the system prompts (tools/guide.ts, ownGuide). */
export function chatsGuide(kind: "chat" | "code" | "talk"): string {
  const base =
    "Its chats: find them (chats_list: by words, project, what they're doing), read one (chat_read), send one a message (chat_send), stop one (chat_stop), rename one (chat_rename), put a chat in code mode into the project on its folder (chat_to_project)";
  const startIt = kind === "talk" ? "" : ", start one (chat_start: a plain chat, or in a project)";
  const go =
    " When the user asks to be taken somewhere (a chat, a project, an app, Mail, Search, Settings, the terminal, a new chat), go_to takes them there; only then, never on your own.";
  return kind === "talk"
    ? `${base}. Your tasks are the chats you started (chats_list with mine; chat_read, chat_send and chat_stop work on them without asking).${go}`
    : `${base}${startIt}.${go}`;
}
export { pickChat } from "./pick";
