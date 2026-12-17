// Small readers of what a tool call was given and gave back: an edit's line counts, a question's options, a
// helper's report, a tool's result as text; and the plan file, which isn't a file of the project.
import path from "node:path";
import type { CodeQuestion, CodeStep } from "../../../shared/code";

/** The file the harness keeps its plan in while in plan mode (in its own config folder, not the project). */
export const isPlanFile = (file: string | undefined) =>
  !!file && /\/(claude-config|\.claude)\/plans\/[^/]+\.md$/.test(file);
/** The plan file is the harness's own note, not a file of the project: its step doesn't count as a change to the folder
 *  (no file to open, no lines added). */
export function notProject(step: CodeStep) {
  step.kind = "other";
  delete step.file;
  delete step.changes;
  delete step.added;
  delete step.removed;
  delete step.line;
}

/** A command without the "cd <the folder> &&" a model likes to put in front (it runs there anyway): for its label. */
export function inFolder(folder: string, command: string): string {
  const m = /^cd\s+("([^"]+)"|'([^']+)'|(\S+))\s*(?:&&|;)\s*/.exec(command);
  if (!m) return command;
  // (Git Bash writes a drive as /c/…)
  const same = (p: string) =>
    path.resolve(p.replace(/^\/([a-zA-Z])\//, "$1:/")).toLowerCase() === path.resolve(folder).toLowerCase();
  return same(m[2] || m[3] || m[4]) && command.length > m[0].length ? command.slice(m[0].length) : command;
}

/** How many lines an edit put in and took out: what's left of each side once the lines they share at the start and
 *  the end are set aside. */
export function lineCounts(old: string, now: string): { added: number; removed: number } {
  const a = old ? old.split("\n") : [],
    b = now ? now.split("\n") : [];
  let s = 0,
    e = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { added: b.length - s - e, removed: a.length - s - e };
}

/** The questions of an AskUserQuestion call, as the page shows them. */
export function questionsOf(input: any): CodeQuestion[] {
  return (Array.isArray(input?.questions) ? input.questions : [])
    .filter((q: any) => typeof q?.question === "string")
    .map((q: any): CodeQuestion => ({
      q: q.question,
      ...(typeof q.header === "string" && q.header ? { header: q.header } : {}),
      options: (Array.isArray(q.options) ? q.options : [])
        .filter((o: any) => typeof o?.label === "string")
        .map((o: any) => ({
          label: o.label,
          ...(typeof o.description === "string" && o.description ? { description: o.description } : {}),
        })),
      ...(q.multiSelect ? { multi: true } : {}),
    }));
}
/** A helper's report as the harness hands it back, without the harness's own words around it: the note of which
 *  tools it used, the frame that says it's a helper's report (after which every line is indented), and the counts. */
export function reportOf(text: string): string {
  let t = text
    .replace(/\n?agentId:[^\n]*(\n<usage>[\s\S]*?<\/usage>)?\s*$/, "")
    .replace(/\n?<usage>[\s\S]*?<\/usage>\s*$/, "");
  const frame = /\[Subagent hand-back\][^\n]*\n/.exec(t);
  if (frame)
    t = t
      .slice(frame.index + frame[0].length)
      .split("\n")
      .map((l) => l.replace(/^ {2}/, ""))
      .join("\n");
  else t = t.replace(/^\s*<tools-used-before-summary>[\s\S]*?<\/tools-used-before-summary>\s*/, "");
  return t.trim() || text.trim();
}

/** What a tool gave back, as text. */
export function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((c: any) =>
      c?.type === "text" && typeof c.text === "string" ? c.text : c?.type === "image" ? "[a picture]" : "",
    )
    .filter(Boolean)
    .join("\n");
}
