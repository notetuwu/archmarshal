// The chats (/api/chats/…): the list, one chat, summarizing, forking, renaming, deleting; and one turn of a chat
// (/api/chat).
import type { ChatEvent } from "../../shared/types";
import { findModel } from "../ai";
import { compactChat, contextUse, forkChat } from "../chat";
import { deleteChatFully, newProjectChat, readProject } from "../projects";
import { liveStep, runStates, startRun, turnOf, watchRun } from "../runs";
import { compactCode } from "../code/harness";
import { listChats, readChat, writeChat } from "../store";
import { chatForPage, stepIn } from "../../shared/step-cut";
import { type Req, type Res, body, json } from "./respond";

export async function chatRoutes(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  if (p === "/api/chats" && method === "GET") return json(res, 200, listChats(url.searchParams.get("q") || ""));
  // Summarize the older messages now (the ring in the message box), rather than when the context is full.
  const squeeze = p.match(/^\/api\/chats\/([\w-]+)\/compact$/);
  if (squeeze && method === "POST") {
    const b = await body(req),
      c = readChat(squeeze[1]),
      found = findModel(String(b.model || ""));
    if (!c || !found) return json(res, 400, { error: "A chat and a model are needed" });
    // A chat in code mode: its conversation is the harness's, which summarizes it itself (its /compact).
    if (b.code === true) {
      if (runStates().some((s) => s.chatId === c.id && s.state !== "idle"))
        return json(res, 409, { error: "It's working right now: summarize when it's through." });
      try {
        const r = await compactCode(c, found, AbortSignal.timeout(600_000), String(b.keep || "").slice(0, 2000));
        const now = readChat(c.id) || c,
          last = now.messages.at(-1);
        const summary =
          r.summary ||
          `Claude Code summarized the conversation so far${r.before && r.context ? `: about ${r.before.toLocaleString("en")} tokens before, ${r.context.used.toLocaleString("en")} now` : ""}.`;
        if (now.code) now.code = { ...now.code, session: r.session, ...(r.context ? { context: r.context } : {}) };
        if (last?.role === "assistant") (last.parts ||= []).push({ type: "summary", text: summary });
        writeChat(now);
        return json(res, 200, { done: true, summary, context: r.context || now.code?.context || null });
      } catch (e) {
        return json(res, 400, { error: (e as Error).message });
      }
    }
    const done = await compactChat(c, found, AbortSignal.timeout(180_000), 1);
    if (done) {
      const last = c.messages.at(-1);
      if (last?.role === "assistant") (last.parts ||= []).push({ type: "summary", text: c.summary! });
      writeChat(c);
    }
    return json(res, 200, { done, summary: c.summary || "", context: contextUse(c, found.provider) });
  }
  // Continue in a new chat from here: the chat up to that message, as a new chat (of its project, when it's in one).
  const fork = p.match(/^\/api\/chats\/([\w-]+)\/fork$/);
  if (fork && method === "POST") {
    const c = readChat(fork[1]),
      at = Number((await body(req)).at);
    if (!c || !Number.isInteger(at) || !c.messages[at])
      return json(res, 400, { error: "That message isn't in the chat (any more)." });
    if (runStates().some((s) => s.chatId === c.id && s.state !== "idle" && s.state !== "error"))
      return json(res, 409, { error: "It's working right now: wait until it's through." });
    try {
      const into =
        c.project && readProject(c.project)
          ? readChat(await newProjectChat(c.project, { allow: c.code?.allow, place: "folder" })) || undefined
          : undefined;
      const made = forkChat(c, at, into);
      writeChat(made);
      return json(res, 200, { chatId: made.id, ...(made.project ? { project: made.project } : {}) });
    } catch (e) {
      return json(res, 400, { error: (e as Error).message });
    }
  }
  const one = p.match(/^\/api\/chats\/([\w-]+)$/);
  // (?model=…: with how full that model's context is with this chat.)
  if (one && method === "GET") {
    const c = readChat(one[1]),
      found = findModel(url.searchParams.get("model") || "");
    return c
      ? json(res, 200, { ...chatForPage(c), ...(found ? { context: contextUse(c, found.provider) } : {}) })
      : json(res, 404, { error: "No such chat" });
  }
  // One step's output and command in full, which the chat above was sent cut (shared/step-cut.ts): from the turn that
  // runs now, else from the chat on disk.
  const step = p.match(/^\/api\/chats\/([\w-]+)\/steps\/([^/]+)$/);
  if (step && method === "GET") {
    const id = decodeURIComponent(step[2]),
      s = liveStep(step[1], id) || stepIn(readChat(step[1]) || { messages: [] }, id);
    return s ? json(res, 200, { output: s.output, command: s.command }) : json(res, 404, { error: "No such step" });
  }
  // (Everything of it: its copy, its project's list, Keep going's pictures, its browser. Refused while it works.)
  if (one && method === "DELETE") {
    try {
      await deleteChatFully(one[1]);
    } catch (e) {
      return json(res, (e as { status?: number }).status || 500, { error: (e as Error).message });
    }
    return json(res, 200, { ok: true });
  }
  if (one && method === "PATCH") {
    const c = readChat(one[1]),
      title = String((await body(req)).title || "")
        .trim()
        .slice(0, 80);
    if (!c || !title) return json(res, 400, { error: "A chat and a title are needed" });
    c.title = title;
    writeChat(c);
    return json(res, 200, { ok: true });
  }
  // One turn of the chat, streamed as one JSON object per line. The turn itself runs on the server by itself (runs.ts):
  // this is its start and a first look at it, so a page that goes away (closed, reloaded) doesn't stop it. Stopping
  // is POST /api/runs/<chat>/stop.
  if (p === "/api/chat" && method === "POST") {
    const turn = turnOf(await body(req));
    if (turn === "Nothing to send") return json(res, 400, { error: turn });
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" });
    const fail = (error: string): true => {
      res.write(`${JSON.stringify({ type: "error", error } satisfies ChatEvent)}\n`);
      res.end();
      return true;
    };
    if (typeof turn === "string") return fail(turn);
    let chatId: string;
    try {
      chatId = await startRun(turn);
    } catch (e) {
      return fail((e as Error).message);
    }
    watchRun(chatId, req, res);
    return true;
  }
  return false;
}
