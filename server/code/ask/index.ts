// A quick question about code, asked in the editor's text (the page's side is src/code/ext/inlineAsk/): the picked
// model answers it briefly, from the code it's about and some of the file around it, and the answer streams back. It
// is a short conversation that isn't kept; "Continue in a chat" makes it a chat (of the project the folder is, when
// it's one), with the code as its first message's context.
//
//   POST /api/code/x/ask {model, path, root?, rel?, language, lines, kind, name?, code, before, beforeFrom, after,
//        afterFrom, turns: [{q, a}], question}                → {id}: the answer is being written
//   GET  /api/code/x/ask/<id>?at=<n>   → {text, at, done, thinking?, error?}: what was written after the first n
//        characters (it waits up to 12 seconds for more); `error` says in plain words why it stopped
//   POST /api/code/x/ask/<id>/stop     → {ok}: stops it (the box was closed, or Stop pressed)
//   POST /api/code/x/ask/chat {model, path, root?, rel?, language, lines, kind, name?, code, turns: [{q, a, model}]}
//        → {chatId, project?}: the chat that was made
//
// An answer nobody asks after for a while (the page went away) is stopped. A file kept from the model (the project's
// patterns) is refused, as suggestions refuse it (../kept-away.ts).
//
// The parts: prompt.ts (what the model is told), jobs.ts (answers being written), chat.ts (Continue in a chat),
// common.ts (limits, the error).
import { makeChat } from "./chat";
import { Bad, type Reply } from "./common";
import { jobs, poll, start } from "./jobs";

export { keptAway } from "../kept-away";

export async function handle(
  method: string,
  rest: string,
  query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  try {
    if (rest === "" && method === "POST") {
      reply(200, start(body));
      return true;
    }
    if (rest === "/chat" && method === "POST") {
      reply(200, await makeChat(body));
      return true;
    }
    const m = /^\/([\w-]{8,64})(\/stop)?$/.exec(rest);
    if (m && !m[2] && method === "GET") {
      reply(200, await poll(m[1], Math.max(0, Math.floor(Number(query.get("at")) || 0))));
      return true;
    }
    if (m && m[2] && method === "POST") {
      jobs.get(m[1])?.ctrl.abort();
      reply(200, { ok: true });
      return true;
    }
  } catch (e) {
    reply(e instanceof Bad ? e.status : (e as { status?: number }).status || 500, { error: (e as Error).message });
    return true;
  }
  return false;
}
