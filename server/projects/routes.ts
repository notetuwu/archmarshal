// /api/projects and below: the projects, their page's layout, tests, office, and their chats' work.
import { runStates } from "../runs";
import { handleTests } from "../code/tests";
import { suggestRooms } from "../office";
import { postChat } from "./chats";
import { type Reply, Bad } from "./common";
import { create, patch, remove } from "./edit";
import { readLayout, writeLayout } from "./layout";
import { merge, discard } from "./merge";
import { allProjects, need } from "./store";
import { summary } from "./summary";
import { diff } from "./worktrees";

/** /api/projects and below. False: not one of them. */
export async function handleProjects(
  method: string,
  p: string,
  body: any,
  reply: Reply,
  from: { page?: boolean; query?: URLSearchParams } = {},
): Promise<boolean> {
  const parts = p.slice("/api/projects".length).split("/").filter(Boolean),
    [id, sub, chatId, what] = parts;
  try {
    if (!parts.length) {
      if (method === "GET") {
        const runs = new Map(runStates().map((r) => [r.chatId, r]));
        reply(
          200,
          allProjects().map((x) => summary(x, runs)),
        );
      } else if (method === "POST") reply(200, create(body));
      else return false;
    } else if (parts.length === 1) {
      if (method === "GET") {
        const x = need(id);
        reply(200, { ...x, chatIds: x.chats, ...summary(x) });
      } else if (method === "PATCH") reply(200, patch(id, body, from.page));
      else if (method === "DELETE") reply(200, remove(id));
      else return false;
    } else if (sub === "view" && parts.length === 2) {
      if (method === "GET") {
        need(id);
        reply(200, readLayout(id));
      } else if (method === "PUT") reply(200, writeLayout(need(id), body));
      else return false;
    } else if (sub === "tests") {
      if (!handleTests(method, need(id), parts.slice(2), from.query || null, reply)) return false;
    } else if (sub === "office") {
      if (parts.length !== 3 || chatId !== "suggest" || method !== "POST") return false;
      const r = await suggestRooms(need(id), String(body?.model || ""));
      if ("error" in r) throw new Bad(r.status, r.error);
      reply(200, r);
    } else if (sub !== "chats") return false;
    else if (parts.length === 2 && method === "POST") reply(200, await postChat(id, body));
    else if (parts.length === 4 && what === "diff" && method === "GET") reply(200, await diff(need(id), chatId));
    else if (parts.length === 4 && what === "merge" && method === "POST") reply(200, await merge(need(id), chatId));
    else if (parts.length === 4 && what === "discard" && method === "POST") reply(200, await discard(need(id), chatId));
    else return false;
  } catch (e) {
    if (e instanceof Bad) reply(e.status, { error: e.message, ...e.more });
    else reply(500, { error: String((e as Error)?.message || e) });
  }
  return true;
}
