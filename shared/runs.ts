// Turns that run on the server by themselves ("runs"), chats talking to chats, and the messages that wait while a
// chat works: the routes, and what goes over them. Part of projects.ts.

// ---- Runs (server/runs/): turns that go on without the page ----
// A turn of any chat (code or not) runs on the server until it's done, whether or not a page is watching: closing
// the tab, reloading, or opening another chat doesn't stop it. Only Stop does.
// POST /api/runs {chatId?, text, images?, model, tools, focus?, research?, code?} → {chatId}. Starts a turn (the same
//      request as POST /api/chat). 409 when that chat already has a turn running.
// GET  /api/runs/:chatId/events → ndjson: every ChatEvent of the turn running now, from its start, then live, ending
//      with "done"/"error"; when nothing runs, just {type:"done"}. Any number of pages can watch.
// POST /api/runs/:chatId/stop → {ok}
// GET  /api/runs → ChatRun[] for every chat that has run since the server started (idle ones included, with `since`).
// GET  /api/runs/watch → server-sent events: one ChatRun per `data:` line whenever a chat's state or `doing` changes.

// ---- Chats talking to chats (server/own/chats/, served to code chats by server/code/mcp/) ----
// A code chat is given these tools (an MCP server Archmarshal serves itself at /mcp/<token>, one token per run, so it
// knows which chat calls); they are Archmarshal's own tools, which plain chats and the conductor have too. The names
// as the model sees them (the full list, with chat_stop, chat_rename and go_to: own/chats.ts):
//   chats_list(words?, project?, state?, mine?)  chats: id, title, project, model, state; in a project's chat without
//                                              anything given, that project's.
//   chat_send(chat, message, wait?)            a message to another chat: it starts a turn there with "Message from
//                                              <this chat's title>: …"; wait: until that chat answers, and its answer
//                                              is the result. A chat that is working gets it after its turn. Not asked
//                                              within the project, or to a chat this one started; else asked.
//   chat_start(message, project?, model?, title?, mode?, place?, wait?)  a new chat; in a project's chat without
//                                              project, a worker of the project (not asked), told who started it and to
//                                              answer there. wait: until it's done, with its final answer as the result.
//   chat_read(chat, messages?)                 another chat's last answer (or last messages), and what it's doing.
//   models_list()                              the models a new chat can use (id, name, local, whether it can code).
// Limits: no chat may message itself; at most 4 chats started and 12 messages sent per turn, at most 3 levels deep, 8
// messages from chats in a row without the person; a message's turn is
// marked `startedBy`. The person sees each of these calls as a step, and the started chat in the left bar.

/** A message that came from another chat: how its turn's user message is marked (Chat.messages[].from). */
export interface FromChat {
  chatId: string;
  title: string;
}

// ---- Messages sent while a chat works (the queue above the message box, as in Claude desktop) ----
// The person can keep writing while a turn runs. What they send then waits in the chat's queue:
//   - a code chat picks it up by itself at the next break between two steps (as Claude Code does: the message is
//     handed to the running harness, which reads it once the step it's at is through), in the same turn;
//   - any other chat starts on it when the turn is through.
//   Stop ends what it's doing and keeps the queue: it goes on with the next message that waits (to stop for good,
//   take the waiting messages back first, or stop again).
//   "Send now" doesn't wait: what the model is writing or running is interrupted, and it goes on with this message.
// POST   /api/runs/:chatId/queue {text, images?}   → Queued. (Nothing running: the turn simply starts, as POST /api/runs.)
// DELETE /api/runs/:chatId/queue/:id               → {ok} (takes it back; 409 once it was picked up)
// POST   /api/runs/:chatId/queue/:id/now           → {ok}
// PATCH  /api/runs/:chatId/queue/:id {text}        → Queued (edited while it waits)
// The queue is part of ChatRun (`queue`), so /api/runs/watch says when it changes; and in the turn's events a message
// that was picked up arrives as {type: "queued", id, text, images?} at the place in the answer where the model got it
// (the page then shows it as a message of the person's in the middle of the answer, and drops it from the queue).
export interface Queued {
  id: string;
  text: string;
  images?: { type: string; data: string }[];
  at: number;
}
