// A step, from a tool call: its kind, its label in the tense it's in (before it's allowed, while it runs, done), and
// what it shows (a file, a command, a diff, a to-do list). Archmarshal's own tools are worded in describe-ours.ts.
import path from "node:path";
import type { CodeStep } from "../../../shared/code";
import { placeOf, type Scope } from "../scope";
import { cut, OURS, short } from "./common";
import { describeOurs } from "./describe-ours";
import { inFolder, isPlanFile, lineCounts, notProject, questionsOf } from "./step-text";

/** What a step says: before it's allowed ("Run npm test"), while it runs, once done. */
export type Tense = 0 | 1 | 2;
const VERBS: Record<string, [string, string, string]> = {
  run: ["Run", "Running", "Ran"],
  read: ["Read", "Reading", "Read"],
  edit: ["Edit", "Editing", "Edited"],
  write: ["Write", "Writing", "Wrote"],
  grep: ["Search for", "Searching for", "Searched for"],
  glob: ["Look for files named", "Looking for files named", "Looked for files named"],
  fetch: ["Fetch", "Fetching", "Fetched"],
  web: ["Search the web for", "Searching the web for", "Searched the web for"],
  todo: ["Update the to-do list", "Updating the to-do list", "Updated the to-do list"],
  agent: ["Start a helper", "A helper is working", "A helper finished"],
};

/** What the chats working now may reach (scope.ts), by the folder each works in: a project's other folders, and the
 *  files kept from the model. */
export const scopes = new Map<string, Scope>();
const scopeAt = (folder: string) => scopes.get(path.resolve(folder).toLowerCase());

/** Fills a step from the tool's name and what it was called with (which may still be empty: the call is shown as soon
 *  as it starts, before its arguments have all arrived). */
export function describe(step: CodeStep, folder: string, input: any, tense: Tense) {
  const i = input && typeof input === "object" ? input : {},
    tool = step.tool;
  const say = (verb: string, what = "") => {
    step.label = `${VERBS[verb][tense]}${what ? ` ${what}` : ""}`;
  };
  // (Relative to the folder; in one of the project's other folders: under that folder's name, with it as `root`.)
  const at = placeOf(scopeAt(folder), folder, i.file_path ?? i.notebook_path ?? i.path),
    file = at?.file;
  if (at?.root) step.root = at.root;
  else delete step.root;
  if (tool === "Bash" || tool === "PowerShell") {
    step.kind = "run";
    if (typeof i.command === "string") step.command = i.command;
    say("run", step.command ? short(inFolder(folder, step.command)) : "a command");
  } else if (tool === "Read") {
    step.kind = "read";
    if (file) step.file = file;
    const from = Number(i.offset) > 0 ? Number(i.offset) : 0,
      n = Number(i.limit) > 0 ? Number(i.limit) : 0;
    if (from) step.line = from;
    say("read", `${file || "a file"}${from || n ? ` (lines ${from || 1}–${n ? (from || 1) + n - 1 : "end"})` : ""}`);
  } else if (tool === "Edit" || tool === "MultiEdit" || tool === "NotebookEdit") {
    step.kind = "edit";
    if (file) step.file = file;
    const edits: any[] =
      tool === "MultiEdit"
        ? Array.isArray(i.edits)
          ? i.edits
          : []
        : tool === "Edit"
          ? [i]
          : [{ old_string: "", new_string: i.new_source }];
    const changes = edits
      .filter((e) => typeof e?.new_string === "string")
      .map((e) => ({ old: String(e.old_string ?? ""), new: String(e.new_string) }));
    if (changes.length) {
      step.changes = changes.map((c) => ({ old: cut(c.old), new: cut(c.new) }));
      step.added = 0;
      step.removed = 0;
      for (const c of changes) {
        const n = lineCounts(c.old, c.new);
        step.added += n.added;
        step.removed += n.removed;
      }
    }
    say("edit", isPlanFile(file) ? "the plan" : file || "a file");
    if (isPlanFile(file)) notProject(step);
  } else if (tool === "Write") {
    step.kind = "write";
    if (file) step.file = file;
    if (typeof i.content === "string") {
      step.changes = [{ old: "", new: cut(i.content) }];
      step.added = i.content ? i.content.replace(/\n$/, "").split("\n").length : 0;
      step.removed = 0;
      step.line = 1;
    }
    say("write", isPlanFile(file) ? "the plan down" : file || "a file");
    if (isPlanFile(file)) notProject(step);
  } else if (tool === "Grep" || tool === "Glob") {
    step.kind = "search";
    if (typeof i.pattern === "string") step.command = i.pattern;
    say(tool === "Grep" ? "grep" : "glob", `“${short(step.command || "…", 60)}”${file ? ` in ${file}` : ""}`);
  } else if (tool === "TodoWrite") {
    step.kind = "todo";
    if (Array.isArray(i.todos))
      step.todos = i.todos
        .filter((t: any) => typeof t?.content === "string")
        .map((t: any) => ({
          text: t.content,
          status: t.status === "completed" || t.status === "in_progress" ? t.status : "pending",
        }));
    say("todo");
  } else if (tool === "WebFetch" || tool === "WebSearch") {
    step.kind = "web";
    const what = tool === "WebFetch" ? i.url : i.query;
    if (typeof what === "string") step.command = what;
    let host = step.command || "a page";
    try {
      if (tool === "WebFetch") host = new URL(host).hostname.replace(/^www\./, "");
    } catch {
      /* as written */
    }
    say(tool === "WebFetch" ? "fetch" : "web", tool === "WebFetch" ? host : `“${short(host, 60)}”`);
  } else if (tool === "Task" || tool === "Agent") {
    step.kind = "agent";
    if (typeof i.description === "string" && i.description) step.name = short(i.description, 80);
    if (typeof i.prompt === "string" && i.prompt) step.prompt = cut(i.prompt, 12_000);
    if (typeof i.subagent_type === "string" && i.subagent_type && i.subagent_type !== "general-purpose")
      step.agent = short(i.subagent_type, 40);
    say("agent", typeof i.description === "string" && i.description ? `(${short(i.description, 60)})` : "");
  } else if (tool === "AskUserQuestion") {
    step.kind = "question";
    const qs = questionsOf(i);
    if (qs.length) step.questions = qs;
    step.label = tense === 2 && qs[0] ? `Asked: ${short(qs[0].q, 70)}` : "Asked you a question";
  } else if (tool.startsWith(OURS)) {
    describeOurs(step, tool, i, tense);
  } else if (tool === "ExitPlanMode") {
    step.kind = "plan";
    if (typeof i.plan === "string" && i.plan) step.plan = cut(i.plan);
    step.label =
      step.status === "done" ? "Plan approved" : step.status === "denied" ? "Plan sent back" : "Proposed a plan";
  } else {
    step.kind = "other";
    step.label = `${tool}${typeof i.description === "string" && i.description ? `: ${short(i.description, 60)}` : ""}`;
  }
}
