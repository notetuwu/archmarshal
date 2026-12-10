// The tools a project's code chat has for the other chats of its project (shared/projects.ts, "Chats talking to
// chats"): seeing them, sending one a message, starting a new one as a worker, reading one's answer. They're given to
// the harness as an MCP server that Archmarshal serves itself, at /mcp/<token>: a token is made for each run of a chat
// and gone when the run is, so a call says by its address which chat makes it, and nothing else can call.
//
// MCP here is its plain form ("streamable HTTP"): the harness POSTs one JSON-RPC message, and gets the answer as JSON;
// for a tool call as a stream of one message, so a call that waits for another chat (minutes) can be kept open with a
// line now and then. Nothing is ever sent unasked, so there is no stream to GET.
import crypto from "node:crypto";
import type http from "node:http";
import type { CodeAllow } from "../../shared/code";
import type { Chat } from "../../shared/types";
import { findModel, listModels } from "../ai";
import * as projects from "../projects";
import { lastAnswer, runDone, runStates, startRun } from "../runs";
import { ports } from "../share";
import { readChat } from "../store";
import { canCode } from "./harness";

/** What one run of a chat may still do: `starts` and `sends` count its calls; `hops`: how many messages between chats
 *  led to this run without the person writing in between. */
interface Token { chatId: string; starts: number; sends: number; hops: number; stop: AbortController }
const tokens = new Map<string, Token>();
/** How many messages between chats led to a chat's next run (set when one is sent, read when its run starts). */
const hopsFor = new Map<string, number>();
/** Chats that wait for another's answer right now (chat → the one it waits for): two that wait for each other never end. */
const waitsFor = new Map<string, string>();

const MAX_STARTS = 4, MAX_SENDS = 12, MAX_LEVELS = 3, MAX_HOPS = 8, MAX_WAIT = 30 * 60_000;
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/** A token for one run of a chat: the MCP config the harness is started with points at /mcp/<token>. Null: the chat
 *  isn't in a project (or the server doesn't know its own port yet). */
export function mcpFor(chatId: string): { url: string; done: () => void } | null {
  const chat = readChat(chatId);
  if (!chat?.project || !ports.api) return null;
  const token = crypto.randomBytes(24).toString("hex");
  const t: Token = { chatId, starts: 0, sends: 0, hops: hopsFor.get(chatId) || 0, stop: new AbortController() };
  hopsFor.delete(chatId);
  tokens.set(token, t);
  return { url: `http://127.0.0.1:${ports.api}/mcp/${token}`, done: () => { tokens.delete(token); t.stop.abort(); if (waitsFor.has(chatId)) waitsFor.delete(chatId); } };
}

// ---- The tools ---------------------------------------------------------------------------------------------------------

const str = (description: string) => ({ type: "string", description });
const WAIT = { type: "boolean", description: "true: this call only returns once that chat has finished, with its final answer as the result (this can take minutes). false (default): return at once; the chat works on its own and you can look later with chat_read." };
const TOOLS = [
  { name: "chats_list", description: "The chats of this project: each one's id, title, model, whether it is working, waiting for the user or idle, and what it's doing right now. You are one of them (marked).", inputSchema: { type: "object", properties: {} } },
  { name: "chat_send", description: "Sends a message to another chat of this project. It starts a turn there, as if the user had written it, marked as coming from you. A chat that is working gets it after its current turn. Use it to hand over a question or a piece of work to a chat that already knows the matter, or to answer a chat that asked you something.",
    inputSchema: { type: "object", properties: { chat: str("The chat's id (from chats_list), or its exact title."), message: str("What to tell it. It doesn't see your conversation: say everything it needs."), wait: WAIT }, required: ["chat", "message"] } },
  { name: "chat_start", description: `Starts a new chat in this project as a worker on a task, in parallel to you. It has the same tools as you and works in the project's folder (or a copy of its own). Use it for a self-contained piece of work that can go on while you do something else, or that another model does better or cheaper. At most ${MAX_STARTS} per turn.`,
    inputSchema: { type: "object", properties: {
      task: str("The task, complete: the worker knows nothing of your conversation. Say what to do, where, and what to report back."),
      model: str("The model's id, one of models_list (only those that can code). Left out: the project's usual model."),
      title: str("A short name for the chat, as the user will see it in the list."),
      place: { type: "string", enum: ["folder", "worktree"], description: "folder (default): it works in the project's folder itself, like you. worktree: in a copy of its own (a git worktree on its own branch), so its changes can't collide with yours; the user merges them later." },
      wait: WAIT,
    }, required: ["task"] } },
  { name: "chat_read", description: "Another chat's last answer, and what it is doing now.", inputSchema: { type: "object", properties: { chat: str("The chat's id (from chats_list), or its exact title.") }, required: ["chat"] } },
  { name: "models_list", description: "The models a new chat can be started with: id, name, whether it runs on this computer (free, private, slower) and whether it can code (only those can be used for chat_start).", inputSchema: { type: "object", properties: {} } },
];

/** A tool's answer that says it couldn't (the model reads it and goes on). */
class Refused extends Error {}

const modelOf = (chat: Chat) => chat.messages.findLast((m) => m.role === "assistant" && m.model)?.model || "";
/** How many chats stand above this one (the one that started it, the one that started that…). */
function levelOf(chat: Chat): number {
  let n = 0;
  for (let c: Chat | null = chat; c?.startedBy && n < 10; n++) c = readChat(c.startedBy);
  return n;
}

/** The project's chats, each with what it's doing. */
function chatsOf(me: Chat): { chat: Chat; state: string; doing: string }[] {
  const project = projects.readProject(me.project!);
  if (!project) throw new Refused("This chat's project isn't there any more.");
  const runs = new Map(runStates().map((r) => [r.chatId, r]));
  return project.chats.map((id) => readChat(id)).filter((c): c is Chat => !!c).map((chat) => ({ chat, state: runs.get(chat.id)?.state || "idle", doing: (runs.get(chat.id)?.state !== "idle" && runs.get(chat.id)?.doing) || "" }));
}

/** The chat a model means: by its id (or the start of it), or its title. */
function pick(me: Chat, said: unknown): Chat {
  const q = String(said || "").trim(), all = chatsOf(me).map((c) => c.chat);
  if (!q) throw new Refused("Say which chat: its id from chats_list.");
  const hit = all.find((c) => c.id === q) || all.find((c) => c.title.toLowerCase() === q.toLowerCase()) || (q.length >= 6 ? all.filter((c) => c.id.startsWith(q)) : []).find((_, i, l) => l.length === 1);
  if (!hit) throw new Refused(`There is no chat "${q.slice(0, 80)}" in this project. chats_list shows the ones there are.`);
  return hit;
}

/** Waits for a chat's answer on behalf of another (which is marked as waiting meanwhile). */
async function answerOf(t: Token, chatId: string): Promise<string> {
  waitsFor.set(t.chatId, chatId);
  const late = AbortSignal.any([t.stop.signal, AbortSignal.timeout(MAX_WAIT)]);
  try {
    const answer = await runDone(chatId, late);
    if (t.stop.signal.aborted) throw new Refused("Stopped.");
    if (late.aborted) return `It is still working after ${MAX_WAIT / 60_000} minutes. It goes on by itself: look again later with chat_read.`;
    return answer;
  } finally { if (waitsFor.get(t.chatId) === chatId) waitsFor.delete(t.chatId); }
}

/** What a turn of this chat is started with: its own model and folder, as it last worked. */
function turnFor(chat: Chat, fallbackModel: string) {
  const project = projects.readProject(chat.project!);
  const model = modelOf(chat) || project?.defaults.model || fallbackModel;
  const folder = chat.place?.path || chat.code?.folder || project?.folder || "";
  const allow: CodeAllow = chat.code?.allow || project?.defaults.allow || "ask";
  return { chatId: chat.id, images: [], model, tools: true, ...(folder ? { code: { folder, allow } } : {}) };
}

async function call(t: Token, name: string, a: any): Promise<string> {
  const me = readChat(t.chatId);
  if (!me?.project) throw new Refused("This chat isn't part of a project (any more).");
  const from = { chatId: me.id, title: me.title };
  if (name === "chats_list") {
    return chatsOf(me).map(({ chat, state, doing }) => `- ${chat.id}${chat.id === me.id ? " (you)" : ""}: "${chat.title}"${modelOf(chat) ? `, model ${modelOf(chat)}` : ""}, ${state}${doing ? ` (${doing})` : ""}${chat.startedBy ? `, started by ${chat.startedBy === me.id ? "you" : chat.startedBy}` : ""}${chat.place?.kind === "worktree" ? `, works in its own copy (branch ${chat.place.branch || "?"})` : ""}`).join("\n") || "No chats.";
  }
  if (name === "models_list") {
    const list = (await listModels()).models;
    // (Only the ones a chat of a project can work with: the others would only be noise to read.)
    const can = list.filter((m) => m.code);
    return `${can.map((m) => `- ${m.id}: ${m.name} (${m.provider}${m.local ? ", on this computer" : ""})`).join("\n") || "No model here can work in a folder."}${list.length > can.length ? `\n(${list.length - can.length} more models are set up that can't work in a folder: not for chat_start.)` : ""}`;
  }
  if (name === "chat_read") {
    const chat = pick(me, a?.chat), run = chatsOf(me).find((c) => c.chat.id === chat.id);
    return `"${chat.title}" is ${run?.state || "idle"}${run?.doing ? ` (${run.doing})` : ""}.\n\nIts last answer:\n${lastAnswer(chat.id)}`;
  }
  if (name === "chat_send") {
    const chat = pick(me, a?.chat), message = String(a?.message || "").trim(), wait = a?.wait === true;
    if (chat.id === me.id) throw new Refused("That's you: a chat can't message itself.");
    if (!message) throw new Refused("The message is empty.");
    if (++t.sends > MAX_SENDS) throw new Refused(`That's more than ${MAX_SENDS} messages in one turn: stop here and tell the user where things stand.`);
    if (t.hops >= MAX_HOPS) throw new Refused("The chats have been messaging each other for a while without the user: stop here and tell the user where things stand, so they can say how to go on.");
    // (It waits for me, directly or through others: my waiting for it would never end.)
    for (let c: string | undefined = chat.id, n = 0; c && n < 20; c = waitsFor.get(c), n++) if (waitsFor.get(c) === me.id && wait) throw new Refused(`"${chat.title}" is itself waiting for your answer: send without wait, or just answer.`);
    hopsFor.set(chat.id, t.hops + 1);
    const busy = runStates().some((r) => r.chatId === chat.id && (r.state === "working" || r.state === "waiting"));
    await startRun({ ...turnFor(chat, modelOf(me)), text: message.slice(0, 100_000), from });
    if (!wait) return `Sent to "${chat.title}". It works on it by itself${busy ? " once its current turn is through" : ""}; chat_read shows its answer later.`;
    return `"${chat.title}" answered:\n\n${await answerOf(t, chat.id)}`;
  }
  if (name === "chat_start") {
    const task = String(a?.task || "").trim(), wait = a?.wait === true;
    if (!task) throw new Refused("Say what the new chat should do (task).");
    if (levelOf(me) >= MAX_LEVELS - 1) throw new Refused("This chat was itself started by a chat that was started by a chat: it can't start more. Do the work yourself, or report back.");
    if (t.starts >= MAX_STARTS) throw new Refused(`At most ${MAX_STARTS} chats can be started in one turn. Use chat_send for the ones you started, or wait for them.`);
    const project = projects.readProject(me.project);
    if (!project) throw new Refused("This chat's project isn't there any more.");
    const model = String(a?.model || "").trim() || project.defaults.model || modelOf(me), found = findModel(model);
    if (!found) throw new Refused(`There is no model "${model}". models_list shows the ones there are.`);
    if (!canCode(found.provider)) throw new Refused(`${model} can't work in a folder. Pick one that can code (models_list).`);


    t.starts++;
    const place = a?.place === "worktree" ? "worktree" : "folder", allow: CodeAllow = me.code?.allow || project.defaults.allow || "ask";
    const id = await projects.newProjectChat(project.id, { model, allow, place, ...(typeof a?.title === "string" && a.title.trim() ? { title: a.title.trim().slice(0, 80) } : {}), startedBy: me.id });
    const made = readChat(id);
    if (!made) throw new Refused("The chat couldn't be made.");
    const told = `${task.slice(0, 100_000)}\n\n(You were started by that chat as a worker for this task${made.place?.kind === "worktree" ? ", in a copy of the project of your own (a git worktree): change files only there" : ""}. ${wait ? "It waits for you: your final answer is handed back to it as it is, so end with a short, complete report of what you did and found." : `It doesn't wait: when you're done, send it a short, complete report with chat_send to chat ${me.id}.`})`;
    hopsFor.set(id, t.hops + 1);
    await startRun({ ...turnFor(made, model), model, text: told, from });
    if (!wait) return `Started "${made.title}" (chat ${id}) with ${model}. It works by itself and will send you its report; chats_list shows how it's doing.`;
    return `"${made.title}" (chat ${id}) is done. Its answer:\n\n${await answerOf(t, id)}`;
  }
  throw new Refused(`There is no tool ${name}.`);
}

// ---- The line ----------------------------------------------------------------------------------------------------------

function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size > 4e6) { reject(new Error("Too big")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null")); } catch { reject(new Error("Not JSON")); } });
    req.on("error", reject);
  });
}

/** /mcp/<token>. False: not one of them. */
export async function handleMcp(req: http.IncomingMessage, res: http.ServerResponse, p: string): Promise<boolean> {
  const t = tokens.get(p.slice("/mcp/".length).split("/")[0]);
  if (!t) return false;
  const json = (status: number, b?: unknown) => { res.writeHead(status, b === undefined ? {} : { "Content-Type": "application/json" }).end(b === undefined ? undefined : JSON.stringify(b)); };
  // (No stream of the server's own, and no session to end.)
  if (req.method === "GET") { res.writeHead(405, { Allow: "POST" }).end(); return true; }
  if (req.method === "DELETE") { json(200, {}); return true; }
  if (req.method !== "POST") { res.writeHead(405, { Allow: "POST" }).end(); return true; }
  let msg: any;
  try { msg = await readBody(req); } catch { json(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); return true; }
  // (Several at once aren't sent by the harness; were they, each that asks is answered.)
  const list: any[] = Array.isArray(msg) ? msg : [msg], asks = list.filter((m) => m && m.id !== undefined && m.method);
  if (!asks.length) { json(202); return true; }
  const result = (m: any, r: unknown) => ({ jsonrpc: "2.0", id: m.id, result: r });
  const answer = async (m: any): Promise<object> => {
    if (m.method === "initialize") {
      const asked = String(m.params?.protocolVersion || "");
      return result(m, { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[1], capabilities: { tools: {} }, serverInfo: { name: "archmarshal", title: "Archmarshal: this project's chats", version: "1.0.0" },
        instructions: "The other chats of the user's project: see them (chats_list), message one (chat_send), start a new one as a worker (chat_start), read one's answer (chat_read). The user sees every such call, and every chat, live." });
    }
    if (m.method === "ping") return result(m, {});
    if (m.method === "tools/list") return result(m, { tools: TOOLS });
    if (m.method === "tools/call") {
      try { return result(m, { content: [{ type: "text", text: await call(t, String(m.params?.name || ""), m.params?.arguments || {}) }] }); }
      catch (e) { return result(m, { content: [{ type: "text", text: e instanceof Refused ? e.message : `That didn't work: ${(e as Error).message}` }], isError: true }); }
    }
    return { jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Method not found: ${m.method}` } };
  };
  if (asks.length === 1 && asks[0].method === "tools/call") {
    // A call may wait for another chat for minutes: answered as a stream that is kept open, with its one message at the end.
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(": working\n\n");
    const beat = setInterval(() => { try { res.write(": still working\n\n"); } catch { /* gone */ } }, 15_000);
    try { res.write(`event: message\ndata: ${JSON.stringify(await answer(asks[0]))}\n\n`); } finally { clearInterval(beat); res.end(); }
    return true;
  }
  const answers = await Promise.all(asks.map(answer));
  json(200, Array.isArray(msg) ? answers : answers[0]);
  return true;
}
