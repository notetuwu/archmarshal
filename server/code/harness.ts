// Code mode's turn: the Claude Code harness (`claude -p`, no window) run in the chat's folder, with the chat's model
// behind it, and everything it does streamed to the page as steps that open: a file read, an edit, a command.
//
// The harness is talked to as the editor extensions talk to it: one JSON object per line in both directions
// (stream-json). It writes what the model says as it comes, every tool it calls and what came back; and when a tool
// needs the person's say (a command, an edit under "ask") or the model has a question for them (AskUserQuestion), it
// writes a `can_use_tool` request and waits for the answer on its input. The step is then "asking" in the page, and
// the person's answer comes back through POST /api/code/approve.
//
// Which models can drive it: the ones whose server speaks Anthropic's API, since that's all the harness speaks. The
// person's Claude plan (the harness as they use it themselves, their login); Strata and Ollama (both serve
// /v1/messages at their root); an Anthropic key; OpenRouter (which has an endpoint made for it). For all but the plan
// the harness gets a config folder of its own under data/, so the person's login, settings, memory and connectors
// are neither used nor sent anywhere.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Chat, ChatEvent, Part, Provider } from "../../shared/types";
import type { CodeAllow, CodeApproval, CodeQuestion, CodeStep } from "../../shared/code";
import { findClaude } from "../claude";
import { DATA, readSettings } from "../store";
import { usedFolder } from "./workspace";

export interface CodeRun {
  chat: Chat; text: string; folder: string; allow: CodeAllow; found: { provider: Provider; model: string }; signal: AbortSignal;
  send: (ev: ChatEvent) => void; save: () => void; parts: Part[]; grow: (type: "text" | "thinking", delta: string) => void;
}

/** What's kept of a command's output or an edit's text. */
const CUT = 20_000;
const cut = (s: string, n = CUT) => (s.length > n ? `${s.slice(0, n)}\n… (${(s.length - n).toLocaleString()} more characters)` : s);
const short = (s: string, n = 80) => { const one = s.replace(/\s+/g, " ").trim(); return one.length > n ? `${one.slice(0, n - 1)}…` : one; };

/** The harness's tools that make sense here (names this version doesn't have are skipped by it). Left out: the ones
 *  for its own terminal (plan mode, worktrees, schedules), which also keeps what a small local model has to read short. */
const TOOLS = ["Bash", "PowerShell", "Read", "Edit", "Write", "Glob", "Grep", "NotebookEdit", "Task", "TodoWrite", "TaskStop", "BashOutput", "KillShell", "WebFetch", "AskUserQuestion"];

const SYSTEM = "You are working inside the user's personal assistant app, in the folder shown beside the chat. They see every step you take (each file you read, each command) and every file change live, and can open any file there, so be brief: don't paste whole files or long outputs back into your answer, say in a few plain sentences what you did and what's left. When what they want can be understood in ways that lead to different work, ask them with the AskUserQuestion tool before starting rather than guessing.";

// ---- Which models ----------------------------------------------------------------------------------------------------

type How = "plan" | "strata" | "ollama" | "anthropic" | "openrouter";
const howOf = (p: Provider): How | null =>
  p.kind === "claude" ? "plan" : p.id === "strata" ? "strata" : p.kind === "ollama" ? "ollama" : p.cloud === "anthropic" && p.apiKey ? "anthropic" : p.cloud === "openrouter" && p.apiKey ? "openrouter" : null;

/** Whether this model can drive the harness (and so whether Code is offered with it). */
export function canCode(provider: Provider): boolean { return !!howOf(provider) && !!findClaude(); }

/** The harness's own folder for everything that isn't the person's plan: no login, no settings, no memory of theirs. */
const CONFIG = path.join(DATA, "code", "claude-config");

/** The environment and the arguments that point the harness at this model. */
function pointAt(found: CodeRun["found"]): { env: NodeJS.ProcessEnv; args: string[] } {
  const how = howOf(found.provider)!, ai = readSettings().ai, env: NodeJS.ProcessEnv = { ...process.env };
  if (how === "plan") {
    // The plan's login, never a key or another server from the environment.
    for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL"]) delete env[k];
    return { env, args: found.model && found.model !== "default" ? ["--model", found.model] : [] };
  }
  // Nothing inherited that says where to ask or how (a key, a cloud to use, limits); where Git Bash is stays.
  for (const k of Object.keys(env)) if (/^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_CONFIG_DIR$)/i.test(k) && !/GIT_BASH/i.test(k)) delete env[k];
  fs.mkdirSync(CONFIG, { recursive: true });
  Object.assign(env, { CLAUDE_CONFIG_DIR: CONFIG, CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", DISABLE_AUTOUPDATER: "1", DISABLE_TELEMETRY: "1" });
  // (The harness asks for "its" small and big models by these names: all are the one model.)
  const names = { ANTHROPIC_MODEL: found.model, ANTHROPIC_SMALL_FAST_MODEL: found.model, ANTHROPIC_DEFAULT_SONNET_MODEL: found.model, ANTHROPIC_DEFAULT_OPUS_MODEL: found.model, ANTHROPIC_DEFAULT_HAIKU_MODEL: found.model };
  if (how === "anthropic") { env.ANTHROPIC_API_KEY = found.provider.apiKey; return { env, args: ["--model", found.model] }; }
  if (how === "openrouter") Object.assign(env, names, { ANTHROPIC_BASE_URL: "https://openrouter.ai/api", ANTHROPIC_AUTH_TOKEN: found.provider.apiKey, ANTHROPIC_API_KEY: "" });
  if (how === "strata") Object.assign(env, names, { ANTHROPIC_BASE_URL: ai.strataUrl, ANTHROPIC_AUTH_TOKEN: "strata-local", CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(ai.strataCtx), CLAUDE_CODE_MAX_OUTPUT_TOKENS: "8192" });
  if (how === "ollama") Object.assign(env, names, { ANTHROPIC_BASE_URL: ai.ollamaUrl, ANTHROPIC_AUTH_TOKEN: "ollama", CLAUDE_CODE_MAX_CONTEXT_TOKENS: String(ai.numCtx), CLAUDE_CODE_MAX_OUTPUT_TOKENS: "8192" });
  return { env, args: [] };
}

/** A local model server is asked first whether it's there (the harness itself would try for minutes before saying). */
async function reach(found: CodeRun["found"]) {
  const how = howOf(found.provider), ai = readSettings().ai;
  if (how === "strata") {
    const ok = await fetch(`${ai.strataUrl}/v1/models`, { signal: AbortSignal.timeout(4000) }).then((r) => r.ok, () => false);
    if (!ok) throw new Error(`Strata isn't answering at ${ai.strataUrl}. Start it (Settings → Local models), then send this again.`);
  }
  if (how === "ollama") {
    // (Nothing is loaded by this: without a model named it only says so, in Anthropic's words if it speaks them.)
    const status = await fetch(`${ai.ollamaUrl}/v1/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(4000) }).then((r) => r.status, () => 0);
    if (!status) throw new Error(`Ollama isn't answering at ${ai.ollamaUrl}. Start it, then send this again.`);
    if (status === 404 || status === 405) throw new Error("This Ollama is too old for code mode: it doesn't speak the Anthropic API yet (/v1/messages). Update Ollama, then send this again.");
  }
}

// ---- A step, from a tool call ----------------------------------------------------------------------------------------

/** What a step says: before it's allowed ("Run npm test"), while it runs, once done. */
type Tense = 0 | 1 | 2;
const VERBS: Record<string, [string, string, string]> = {
  run: ["Run", "Running", "Ran"], read: ["Read", "Reading", "Read"], edit: ["Edit", "Editing", "Edited"], write: ["Write", "Writing", "Wrote"],
  grep: ["Search for", "Searching for", "Searched for"], glob: ["Look for files named", "Looking for files named", "Looked for files named"],
  fetch: ["Fetch", "Fetching", "Fetched"], web: ["Search the web for", "Searching the web for", "Searched the web for"],
  todo: ["Update the to-do list", "Updating the to-do list", "Updated the to-do list"], agent: ["Start a helper", "A helper is working", "A helper finished"],
};

/** A path as the page names it: relative to the folder with forward slashes, absolute when it's outside. */
function relTo(folder: string, file: unknown): string | undefined {
  if (typeof file !== "string" || !file) return undefined;
  const full = path.resolve(folder, file), rel = path.relative(folder, full);
  return (rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : full).split(path.sep).join("/");
}

/** How many lines an edit put in and took out: what's left of each side once the lines they share at the start and
 *  the end are set aside. */
function lineCounts(old: string, now: string): { added: number; removed: number } {
  const a = old ? old.split("\n") : [], b = now ? now.split("\n") : [];
  let s = 0, e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { added: b.length - s - e, removed: a.length - s - e };
}

/** The questions of an AskUserQuestion call, as the page shows them. */
function questionsOf(input: any): CodeQuestion[] {
  return (Array.isArray(input?.questions) ? input.questions : []).filter((q: any) => typeof q?.question === "string").map((q: any): CodeQuestion => ({
    q: q.question, ...(typeof q.header === "string" && q.header ? { header: q.header } : {}),
    options: (Array.isArray(q.options) ? q.options : []).filter((o: any) => typeof o?.label === "string").map((o: any) => ({ label: o.label, ...(typeof o.description === "string" && o.description ? { description: o.description } : {}) })),
    ...(q.multiSelect ? { multi: true } : {}),
  }));
}

/** Fills a step from the tool's name and what it was called with (which may still be empty: the call is shown as soon
 *  as it starts, before its arguments have all arrived). */
function describe(step: CodeStep, folder: string, input: any, tense: Tense) {
  const i = input && typeof input === "object" ? input : {}, tool = step.tool;
  const say = (verb: string, what = "") => { step.label = `${VERBS[verb][tense]}${what ? ` ${what}` : ""}`; };
  const file = relTo(folder, i.file_path ?? i.notebook_path ?? i.path);
  if (tool === "Bash" || tool === "PowerShell") {
    step.kind = "run";
    if (typeof i.command === "string") step.command = i.command;
    say("run", step.command ? short(step.command) : "a command");
  } else if (tool === "Read") {
    step.kind = "read";
    if (file) step.file = file;
    const from = Number(i.offset) > 0 ? Number(i.offset) : 0, n = Number(i.limit) > 0 ? Number(i.limit) : 0;
    if (from) step.line = from;
    say("read", `${file || "a file"}${from || n ? ` (lines ${from || 1}–${n ? (from || 1) + n - 1 : "end"})` : ""}`);
  } else if (tool === "Edit" || tool === "MultiEdit" || tool === "NotebookEdit") {
    step.kind = "edit";
    if (file) step.file = file;
    const edits: any[] = tool === "MultiEdit" ? (Array.isArray(i.edits) ? i.edits : []) : tool === "Edit" ? [i] : [{ old_string: "", new_string: i.new_source }];
    const changes = edits.filter((e) => typeof e?.new_string === "string").map((e) => ({ old: String(e.old_string ?? ""), new: String(e.new_string) }));
    if (changes.length) {
      step.changes = changes.map((c) => ({ old: cut(c.old), new: cut(c.new) }));
      step.added = 0; step.removed = 0;
      for (const c of changes) { const n = lineCounts(c.old, c.new); step.added += n.added; step.removed += n.removed; }
    }
    say("edit", file || "a file");
  } else if (tool === "Write") {
    step.kind = "write";
    if (file) step.file = file;
    if (typeof i.content === "string") { step.changes = [{ old: "", new: cut(i.content) }]; step.added = i.content ? i.content.replace(/\n$/, "").split("\n").length : 0; step.removed = 0; step.line = 1; }
    say("write", file || "a file");
  } else if (tool === "Grep" || tool === "Glob") {
    step.kind = "search";
    if (typeof i.pattern === "string") step.command = i.pattern;
    say(tool === "Grep" ? "grep" : "glob", `“${short(step.command || "…", 60)}”${file ? ` in ${file}` : ""}`);
  } else if (tool === "TodoWrite") {
    step.kind = "todo";
    if (Array.isArray(i.todos)) step.todos = i.todos.filter((t: any) => typeof t?.content === "string").map((t: any) => ({ text: t.content, status: t.status === "completed" || t.status === "in_progress" ? t.status : "pending" }));
    say("todo");
  } else if (tool === "WebFetch" || tool === "WebSearch") {
    step.kind = "web";
    const what = tool === "WebFetch" ? i.url : i.query;
    if (typeof what === "string") step.command = what;
    let host = step.command || "a page";
    try { if (tool === "WebFetch") host = new URL(host).hostname.replace(/^www\./, ""); } catch { /* as written */ }
    say(tool === "WebFetch" ? "fetch" : "web", tool === "WebFetch" ? host : `“${short(host, 60)}”`);
  } else if (tool === "Task" || tool === "Agent") {
    step.kind = "agent";
    say("agent", typeof i.description === "string" && i.description ? `(${short(i.description, 60)})` : "");
  } else if (tool === "AskUserQuestion") {
    step.kind = "question";
    const qs = questionsOf(i);
    if (qs.length) step.questions = qs;
    step.label = tense === 2 && qs[0] ? `Asked: ${short(qs[0].q, 70)}` : "Asked you a question";
  } else {
    step.kind = "other";
    step.label = `${tool}${typeof i.description === "string" && i.description ? `: ${short(i.description, 60)}` : ""}`;
  }
}

/** What a tool gave back, as text. */
function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((c: any) => (c?.type === "text" && typeof c.text === "string" ? c.text : c?.type === "image" ? "[a picture]" : "")).filter(Boolean).join("\n");
}

// ---- Asking the person -----------------------------------------------------------------------------------------------

/** The steps that are asking, by chat and step: how the person's answer reaches the run that waits for it. */
const waiting = new Map<string, (a: CodeApproval | null) => void>();
const keyOf = (chatId: string, stepId: string) => `${chatId}\n${stepId}`;

/** The person's answer to a step that is asking. False: nothing was waiting for it. */
export function approve(a: CodeApproval): boolean {
  if (!a || typeof a.chatId !== "string" || typeof a.stepId !== "string") return false;
  const answer = waiting.get(keyOf(a.chatId, a.stepId));
  if (!answer) return false;
  const answers: Record<string, string> = {};
  if (a.answers && typeof a.answers === "object") for (const [q, v] of Object.entries(a.answers)) if (typeof v === "string") answers[q] = v.slice(0, 4000);
  answer({ chatId: a.chatId, stepId: a.stepId, allow: a.allow === true, always: a.always === true, answers });
  return true;
}

/** "Don't ask again for the like of it", per chat, until the server restarts: a tool; for a command the way it starts
 *  ("npm test"), or that very command. */
interface Rule { tool: string; prefix?: string; exact?: string }
const allowed = new Map<string, Rule[]>();
const isShell = (tool: string) => tool === "Bash" || tool === "PowerShell";
/** One plain command: nothing chained, piped, redirected or substituted in it (those are always asked). */
const plainCommand = (c: string) => !/[;&|<>`$(){}\r\n]/.test(c);
const starts = (c: string, prefix: string) => c === prefix || c.startsWith(`${prefix} `);

/** The rule an "always" makes of a request. For a command: the start the harness itself suggests ("npm test *"), when
 *  the command is a plain one; that exact command otherwise. */
function ruleOf(q: any): Rule {
  const tool = String(q.tool_name);
  if (!isShell(tool)) return { tool };
  const command = String(q.input?.command || "");
  const hints: any[] = (Array.isArray(q.permission_suggestions) ? q.permission_suggestions : []).flatMap((s: any) => (s?.type === "addRules" && Array.isArray(s.rules) ? s.rules : []));
  const hint = hints.map((h) => (h?.toolName === tool && typeof h.ruleContent === "string" ? /^(.+?)(:| )\*$/.exec(h.ruleContent)?.[1] : undefined)).find(Boolean);
  return hint && plainCommand(command) && starts(command, hint) ? { tool, prefix: hint } : { tool, exact: command };
}
function covered(chatId: string, q: any): boolean {
  const tool = String(q.tool_name), command = String(q.input?.command || "");
  return (allowed.get(chatId) || []).some((r) => r.tool === tool && (!isShell(tool) || r.exact === command || (!!r.prefix && plainCommand(command) && starts(command, r.prefix))));
}

// ---- The run -----------------------------------------------------------------------------------------------------------

/** The session to go on with isn't there (it was made with another model's config, or cleaned away). */
class NoSession extends Error {}

/** Ends the harness and everything it started (on Windows a plain kill leaves the commands it runs). */
function killTree(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null || child.signalCode !== null || !child.pid) return;
  if (process.platform === "win32") {
    try { spawn("taskkill", ["/T", "/F", "/PID", String(child.pid)], { windowsHide: true, stdio: "ignore" }).on("error", () => child.kill()); } catch { child.kill(); }
  } else { try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill(); } }
}

/** What was said in the chat before the harness came into it (or before its session was lost), for a session that
 *  starts fresh: the summary and the last messages, shortened. */
function earlier(chat: Chat): string {
  const before = chat.history.slice(chat.summarized || 0, -1).filter((m) => m.role === "user" || (m.role === "assistant" && m.content.trim()));
  if (!before.length && !chat.summary) return "";
  let said = before.map((m) => `[${m.role === "user" ? "User" : "Assistant"}]\n${m.content.length > 3000 ? `${m.content.slice(0, 3000)}…` : m.content}`).join("\n\n");
  if (said.length > 14_000) said = `…${said.slice(-14_000)}`;
  return `${chat.summary ? `Summary of the conversation so far:\n${chat.summary}\n\n` : ""}${said ? `The conversation so far:\n\n${said}\n\n` : ""}The user's message now:\n\n`;
}

/** An error of the harness in plain words. */
function plainError(msg: string, found: CodeRun["found"]): string {
  const how = howOf(found.provider), where = how === "plan" ? "Claude" : found.provider.name;
  if (/ECONNREFUSED|Connection error|fetch failed|ENOTFOUND|ETIMEDOUT/i.test(msg)) return `${where} isn't answering${found.provider.local ? " (is it still running?)" : " (is the internet there?)"}: ${short(msg, 200)}`;
  if (/\b401\b|authentication|invalid.*api.?key|\/login/i.test(msg)) return how === "plan" ? "Claude Code isn't signed in. Run “claude” in a terminal once and sign in." : `${where} refused the key: ${short(msg, 200)}`;
  return msg.slice(0, 600);
}

/** One start of the harness: resolves when it's through with the turn. */
function once(r: CodeRun, bin: string, resume: string | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const { env, args: modelArgs } = pointAt(r.found), how = howOf(r.found.provider)!;
    const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--strict-mcp-config",
      "--permission-prompt-tool", "stdio", "--permission-mode", r.allow === "all" ? "bypassPermissions" : r.allow === "edits" ? "acceptEdits" : "default",
      // (Searching the web is done by Anthropic's servers: only they have it.)
      "--tools", [...TOOLS, ...(how === "plan" || how === "anthropic" ? ["WebSearch"] : [])].join(","),
      "--append-system-prompt", SYSTEM, ...modelArgs, ...(resume ? ["--resume", resume] : [])];
    let child: ChildProcessWithoutNullStreams;
    try { child = spawn(bin, args, { cwd: r.folder, windowsHide: true, env, detached: process.platform !== "win32" }); }
    catch (e) { return reject(new Error(`Claude Code couldn't be started: ${(e as Error).message}`)); }

    let buf = "", stderr = "", result: any = null, settled = false, gap = false, endTimer: NodeJS.Timeout | undefined;
    /** The steps of this run by the tool call's id; when each started; the calls of the message being streamed by their place in it. */
    const steps = new Map<string, CodeStep>(), began = new Map<string, number>(), inputs = new Map<string, any>(), streamed = new Set<string>(), asked = new Set<string>();
    const write = (o: object) => { try { child.stdin.write(`${JSON.stringify(o)}\n`); } catch { /* it's gone */ } };
    const show = (step: CodeStep) => r.send({ type: "code", part: step });

    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(endTimer);
      r.signal.removeEventListener("abort", stop);
      for (const id of asked) waiting.get(keyOf(r.chat.id, id))?.(null);
      // Whatever didn't get its result: stopped, or left behind by a harness that ended early.
      for (const s of steps.values()) if (s.status === "running" || s.status === "asking") { s.status = "error"; s.note = r.signal.aborted ? "Stopped" : "Didn't finish"; show(s); }
      if (err) reject(err); else resolve();
    };
    const stop = () => { killTree(child); finish(new Error("Cancelled")); };
    if (r.signal.aborted) return stop();
    r.signal.addEventListener("abort", stop);

    /** The step of a tool call: the one there is, or a new one at the end of the answer. */
    const stepOf = (id: string, tool: string, input: any): CodeStep => {
      let step = steps.get(id);
      if (!step) {
        step = { type: "code", id, tool, kind: "other", label: tool, status: "running" };
        steps.set(id, step); began.set(id, Date.now());
        r.parts.push(step);
      }
      // (The call is first seen as it starts, with nothing in it yet: what it's called with comes after.)
      if (input && typeof input === "object" && Object.keys(input).length) inputs.set(id, input); else input = inputs.get(id);
      describe(step, r.folder, input, step.status === "running" ? 1 : step.status === "done" || step.status === "error" ? 2 : 0);
      return step;
    };

    /** The harness asks whether a tool may run, or the model asks the person something. */
    const ask = async (ev: any) => {
      const q = ev.request, id = String(q.tool_use_id || `ask-${ev.request_id}`), tool = String(q.tool_name || "");
      const reply = (response: object) => write({ type: "control_response", response: { subtype: "success", request_id: ev.request_id, response } });
      const step = stepOf(id, tool, q.input);
      const question = tool === "AskUserQuestion";
      if (!question && (r.allow === "all" || covered(r.chat.id, q))) { show(step); return reply({ behavior: "allow", updatedInput: q.input || {} }); }
      step.status = "asking";
      describe(step, r.folder, q.input, 0);
      if (!question && typeof q.decision_reason === "string" && q.decision_reason) step.note = short(q.decision_reason, 200); else delete step.note;
      show(step); r.save();
      asked.add(id);
      const said = await new Promise<CodeApproval | null>((answer) => waiting.set(keyOf(r.chat.id, id), answer));
      waiting.delete(keyOf(r.chat.id, id)); asked.delete(id);
      if (!said || settled) return;
      delete step.note;
      if (question) {
        if (said.allow && said.answers && Object.keys(said.answers).length) {
          step.answers = said.answers; step.status = "done";
          describe(step, r.folder, q.input, 2);
          reply({ behavior: "allow", updatedInput: { ...(q.input || {}), answers: said.answers } });
        } else {
          step.status = "denied";
          reply({ behavior: "deny", message: "The person chose not to answer this question. Go on with your best judgement, or say what you need to know." });
        }
      } else if (said.allow) {
        if (said.always) allowed.set(r.chat.id, [...(allowed.get(r.chat.id) || []), ruleOf(q)].slice(-200));
        step.status = "running"; began.set(id, Date.now());
        describe(step, r.folder, q.input, 1);
        reply({ behavior: "allow", updatedInput: q.input || {} });
      } else {
        step.status = "denied";
        reply({ behavior: "deny", message: "The person said no to this. Don't try to get it done another way: go on without it, or ask them what they'd like instead." });
      }
      show(step); r.save();
    };

    /** A tool's result: its step is done. */
    const done = (block: any, extra: any) => {
      const id = String(block.tool_use_id || ""), step = steps.get(id);
      if (!step) return;
      const text = resultText(block.content), ms = Date.now() - (began.get(id) || Date.now());
      if (step.kind === "question") { if (step.status !== "done") step.status = "denied"; step.ms = ms; show(step); r.save(); return; }
      if (step.status !== "denied") {
        step.status = block.is_error ? "error" : "done";
        step.output = cut(text);
        if (block.is_error) step.note = short(text.replace(/^Error:\s*/i, "").split("\n").find((l) => l.trim()) || "", 200); else delete step.note;
        // What the harness itself says of it: where a read began, where an edit landed.
        if (extra && typeof extra === "object") {
          if (step.kind === "read" && extra.file?.startLine > 0) step.line = extra.file.startLine;
          const hunk = (step.kind === "edit" || step.kind === "write") && Array.isArray(extra.structuredPatch) ? extra.structuredPatch[0] : null;
          if (hunk && Array.isArray(hunk.lines) && hunk.newStart > 0) {
            // (The first line that changed: after the lines of the hunk that only stand around it.)
            const first = hunk.lines.findIndex((l: unknown) => typeof l === "string" && (l.startsWith("+") || l.startsWith("-")));
            step.line = hunk.newStart + Math.max(0, first);
            if (step.kind === "write") {
              const all: string[] = extra.structuredPatch.flatMap((h: any) => (Array.isArray(h?.lines) ? h.lines : []));
              step.added = all.filter((l) => l.startsWith("+")).length; step.removed = all.filter((l) => l.startsWith("-")).length;
            }
          } else if (step.kind === "edit" && typeof extra.originalFile === "string" && typeof extra.oldString === "string" && extra.oldString) {
            const at = extra.originalFile.replace(/\r\n/g, "\n").indexOf(extra.oldString.replace(/\r\n/g, "\n"));
            if (at >= 0) step.line = extra.originalFile.replace(/\r\n/g, "\n").slice(0, at).split("\n").length;
          }
        }
        const input = step.kind === "read" && extra?.file?.numLines > 0 && extra.file.totalLines > extra.file.numLines ? { file_path: step.file, offset: extra.file.startLine, limit: extra.file.numLines } : null;
        describe(step, r.folder, input || inputs.get(id), 2);
      }
      step.ms = ms;
      show(step); r.save();
    };
    const line = (text: string) => {
      let ev: any;
      try { ev = JSON.parse(text); } catch { return; }
      if (ev.type === "system" && ev.subtype === "init") {
        if (typeof ev.session_id === "string") { r.chat.code = { folder: r.folder, allow: r.allow, session: ev.session_id }; r.save(); }
      } else if (ev.type === "stream_event") {
        const e = ev.event || {}, own = !ev.parent_tool_use_id;
        // (A helper's own words aren't the answer: what it found comes back as its step's result.)
        if (e.type === "message_start" && own) { if (e.message?.id) streamed.add(e.message.id); gap = true; }
        else if (e.type === "content_block_start" && e.content_block?.type === "tool_use") show(stepOf(String(e.content_block.id), String(e.content_block.name), e.content_block.input));
        else if (e.type === "content_block_delta" && own) {
          const d = e.delta || {};
          if (d.type === "thinking_delta" && d.thinking) r.grow("thinking", d.thinking);
          if (d.type === "text_delta" && d.text) {
            // (Text after a pause for another request to the model, with no step in between: a new paragraph.)
            const last = r.parts.at(-1);
            r.grow("text", gap && last?.type === "text" && last.text.trim() ? `\n\n${d.text}` : d.text);
            gap = false;
          }
        }
      } else if (ev.type === "assistant") {
        for (const b of ev.message?.content || []) {
          if (b?.type === "tool_use") show(stepOf(String(b.id), String(b.name), b.input));
          // (Not streamed, as some servers do: the text as a whole.)
          else if (b?.type === "text" && b.text && !ev.parent_tool_use_id && !streamed.has(ev.message?.id)) r.grow("text", b.text);
        }
      } else if (ev.type === "user") {
        const blocks = Array.isArray(ev.message?.content) ? ev.message.content : [];
        const results = blocks.filter((b: any) => b?.type === "tool_result");
        for (const b of results) done(b, results.length === 1 ? ev.tool_use_result : null);
      } else if (ev.type === "control_request") {
        if (ev.request?.subtype === "can_use_tool") void ask(ev);
        else write({ type: "control_response", response: { subtype: "error", request_id: ev.request_id, error: "Not supported here." } });
      } else if (ev.type === "result") {
        result = ev;
        // Its turn is over: the input is closed so it ends (and it's ended if it doesn't).
        try { child.stdin.end(); } catch { /* gone */ }
        endTimer = setTimeout(() => killTree(child), 10_000);
      }
    };

    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { const text = buf.slice(0, i); buf = buf.slice(i + 1); if (!settled) line(text); }
    });
    child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4000); });
    child.stdin.on("error", () => {});
    child.on("error", (e) => finish(new Error(`Claude Code couldn't be started: ${e.message}`)));
    child.on("close", (code) => {
      if (buf.trim() && !settled) line(buf);
      const said = stderr.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("[claude-code:")).pop() || "";
      // (The session to go on with isn't there: said on its way out, or as the turn's result, depending on the version.)
      if (resume && !steps.size && /No conversation found/i.test(`${stderr} ${result?.is_error ? JSON.stringify(result.errors || result.result || "") : ""}`)) return finish(new NoSession());
      if (!result) {
        return finish(new Error(plainError(`Claude Code stopped without finishing (${code})${said ? `: ${said}` : how === "plan" ? ": is it signed in? Run “claude” in a terminal once." : "."}`, r.found)));
      }
      if (result.is_error) return finish(new Error(plainError(String(result.result || (Array.isArray(result.errors) && result.errors[0]) || (result.subtype === "error_max_turns" ? "It stopped after too many steps. Say “go on” to continue." : `Claude Code stopped (${result.subtype || "error"}).`)), r.found)));
      // (Nothing was written as an answer but the result has one.)
      if (typeof result.result === "string" && result.result.trim() && !r.parts.some((p) => p.type === "text" && p.text.trim())) r.grow("text", result.result);
      finish();
    });

    // The message: the person's words (after what was said before, for a session that starts fresh), and their pictures.
    const mine = r.chat.history.at(-1), images = mine?.role === "user" ? mine.images || [] : [];
    const content = [...images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.type, data: i.data } })), { type: "text", text: (resume ? "" : earlier(r.chat)) + r.text }];
    write({ type: "user", message: { role: "user", content } });
  });
}

/** One turn of a chat in code mode. The harness goes on in its own session where the chat's last turn ended; when
 *  that session is gone it starts fresh, told what was said before. */
export async function runCode(r: CodeRun): Promise<void> {
  const from = r.parts.length;
  try {
    const bin = findClaude();
    if (!bin) throw new Error("Claude Code wasn't found on this computer, and code mode works through it. Install it (claude.com/claude-code), or set CLAUDE_BIN to its path.");
    if (!howOf(r.found.provider)) throw new Error(`${r.found.provider.name} can't be used for code mode: it needs a model from your Claude plan, Strata, Ollama, an Anthropic key or OpenRouter. Pick one of those, or switch Code off.`);
    let dir = false;
    try { dir = fs.statSync(r.folder).isDirectory(); } catch { /* not there */ }
    if (!dir) throw new Error(`The folder ${r.folder} isn't there (any more). Pick another one for this chat.`);
    const session = r.chat.code && path.resolve(r.chat.code.folder) === path.resolve(r.folder) ? r.chat.code.session : undefined;
    r.chat.code = { folder: r.folder, allow: r.allow, ...(session ? { session } : {}) };
    r.save();
    usedFolder(r.folder);
    await reach(r.found);
    if (r.signal.aborted) throw new Error("Cancelled");
    try { await once(r, bin, session); }
    catch (e) {
      if (!(e instanceof NoSession)) throw e;
      delete r.chat.code.session;
      await once(r, bin, undefined);
    }
  } finally {
    // For the chat's own record (its title, a later turn without code mode, a session that has to start fresh): the
    // answer, and in a line what was done.
    const mine = r.parts.slice(from);
    const did = mine.flatMap((p) => (p.type === "code" && p.kind !== "read" && p.kind !== "search" && (p.status === "done" || p.status === "error") ? [p.label] : []));
    const text = mine.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("\n\n").trim();
    if (r.chat.history.at(-1)?.role === "user" && (text || did.length)) {
      r.chat.history.push({ role: "assistant", content: `${text || "(no answer)"}${did.length ? `\n\n(Done in ${r.folder}: ${did.slice(0, 30).join("; ")}${did.length > 30 ? "; …" : ""})` : ""}` });
    }
  }
}
