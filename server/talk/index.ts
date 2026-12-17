// Conversation mode (src/voice/Talk.tsx): the person talks with a chat, and it talks back, while the work is done in
// the background. One model can't do both at once (a model on this computer answers one request at a time), so the
// chat's turns are answered by the conversation model (Settings → Conversation mode; the chat's own by default), which
// doesn't do the work itself: it hands each task to a background chat run by the work model (the one picked in the
// chat), through the tools below, given to it as a built-in app the way the apps' tools are (agent mode). The tasks are
// ordinary chats, started as a project's chat_start starts a worker (server/code/mcp/): in the chat's project, or in
// its folder, or without a folder as a plain chat with the apps. Whatever they do is shown and asked as in any chat.
//
// The page hears what the tasks do from the runs (/api/runs/watch, as the island does) and, at a quiet moment, sends
// the conductor a turn with the news (`talk.news`): finished, failed, asks something, wants an OK. For an OK the
// conductor asks the person aloud; their answer in their next message lets it allow or deny that one step
// (tasks_decide): never "always", never in a turn that is news, and only what the harness asks the person at all
// (anything its rules refuse is refused before it asks).
//
//   GET /api/talk/:chatId/tasks         → [{chatId, title, state, doing}]: the tasks this chat started
//   GET /api/talk/:chatId/news/:taskId  → {text, title}: what the conductor is told of a task now
import type { Chat } from "../../shared/types";
import { readChat } from "../store";
import { newsOf, stateOf, tasksOf } from "./tasks";

export { talkLogged } from "./log";
export type { TalkTurn } from "./turn";
export { talkOf } from "./turn";
export { askingOf, askWords, newsOf, tasksNow } from "./tasks";
export { talkSystem } from "./system";
export { talkApp } from "./app";
export { tuck } from "./tuck";

/** /api/talk/… False: not one of them. */
export function handleTalk(method: string, p: string, json: (status: number, body: unknown) => void): boolean {
  const m = p.match(/^\/api\/talk\/([\w-]+)\/(tasks|news\/([\w-]+))$/);
  if (!m || method !== "GET") return false;
  if (m[2] === "tasks") {
    const list = [...tasksOf(m[1])]
      .map((id) => readChat(id))
      .filter((c): c is Chat => !!c)
      .map((c) => ({ chatId: c.id, title: c.title, ...stateOf(c.id) }));
    json(200, list);
    return true;
  }
  const n = newsOf(m[1], m[3]);
  json(n ? 200 : 404, n || { error: "Nothing new of that task." });
  return true;
}
