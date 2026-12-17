// The policy's answers to the harness: whether a tool call may go ahead unasked (judge), whether a command may run
// (judgeCommand), and plan mode's look (judgeLook).
import os from "node:os";
import path from "node:path";
import { judgeText } from "./judge-text";
import { checkPath, inside, isLocalUrl, toPath } from "./paths";
import { ask, OK, type PolicyCtx, short, type St, unsure, type Verdict } from "./types";
import { HARMLESS_TOOLS } from "./words";

/** A shell command, as the Bash tool ("bash") or the PowerShell tool ("ps") would run it. `start`: the folder it starts
 *  in, when that isn't the chat's own (own/terminals.ts). */
export function judgeCommand(command: string, shellKind: "bash" | "ps", ctx: PolicyCtx, start = ctx.cwd): Verdict {
  if (!command.trim()) return OK;
  return judgeText(command, { ctx, cwd: path.resolve(start), shell: shellKind, depth: 0 });
}

/** Plan mode: whether a command (the Bash or PowerShell tool) only reads, so it may run while the plan is made. Null:
 *  it may; else the words that refuse it, for the model. What the policy can't tell is refused too, never asked: the
 *  plan is the place to ask for it. */
export function judgeLook(tool: string, input: any, ctx: PolicyCtx): string | null {
  const i = input && typeof input === "object" ? input : {};
  const v =
    typeof i.command === "string"
      ? judgeCommand(i.command, tool === "PowerShell" ? "ps" : "bash", {
          ...ctx,
          attended: true,
          readOnly: true,
          trusted: [],
        })
      : unsure("the command can't be read");
  if ("allow" in v) return null;
  const why = v.ask.replace(/^(CHANGES|UNSURE): /, "").replace(/\.$/, "");
  // (Unmarked: the paths' own checks, the same in every mode: what's kept from the model, where keys are kept.)
  const head = v.ask.startsWith("CHANGES: ")
    ? "this command changes things"
    : v.ask.startsWith("UNSURE: ")
      ? "this command can't be checked to only read"
      : "this command reaches what's guarded";
  return `Not in Plan mode: ${head} (${why.charAt(0).toLowerCase()}${why.slice(1)}). It can run once the plan is approved: put it in the plan. While planning, only commands that read run (ls/dir, cat/Get-Content, rg/grep/Select-String, Get-ChildItem, git status/log/diff/show).`;
}

/** Whether a tool call may go ahead unasked: in "Keep going", or (`ctx.attended`) in "Edit automatically". */
export function judge(tool: string, input: any, ctx: PolicyCtx): Verdict {
  const i = input && typeof input === "object" ? input : {},
    st: St = { ctx, cwd: path.resolve(ctx.cwd), shell: "bash", depth: 0 };
  if (tool === "Bash" || tool === "PowerShell")
    return typeof i.command === "string"
      ? judgeCommand(i.command, tool === "PowerShell" ? "ps" : "bash", ctx)
      : ask("It runs a command that can't be read.");
  const file = i.file_path ?? i.notebook_path ?? i.path;
  if (tool === "Read" || tool === "Glob" || tool === "Grep" || tool === "LS" || tool === "NotebookRead") {
    if (file !== undefined && typeof file !== "string") return ask("It reads something that can't be placed.");
    const bad = file ? checkPath(file, "read", st) : null;
    if (bad) return bad;
    // (A pattern can name a place by itself: "C:/Users/**", "../**".)
    if (
      tool === "Glob" &&
      typeof i.pattern === "string" &&
      (path.isAbsolute(i.pattern) || /(^|[\\/])\.\.([\\/]|$)/.test(i.pattern) || i.pattern.startsWith("~"))
    ) {
      const fixed =
        i.pattern
          .split(/[\\/]/)
          .filter((s: string, n: number, all: string[]) => !all.slice(0, n + 1).some((x) => /[*?[{]/.test(x)))
          .join("/") || ".";
      return (
        checkPath(i.pattern.startsWith("/") && !fixed.startsWith("/") ? `/${fixed}` : fixed, "read", {
          ...st,
          cwd: file ? toPath(file, st) || st.cwd : st.cwd,
        }) || OK
      );
    }
    return OK;
  }
  if (tool === "Edit" || tool === "Write" || tool === "MultiEdit" || tool === "NotebookEdit") {
    if (typeof file !== "string" || !file) return ask("It changes a file that isn't named.");
    const bad = checkPath(file, "write", st);
    // (Attended: the harness changes files in the chat's folders by itself. One it asks about there is one it guards:
    // git's own files, the editor's and its own settings, a shell's start-up file.)
    if (!bad && ctx.attended && !inside(ctx.temp || os.tmpdir(), toPath(file, st) || ""))
      return ask("It changes a file that's guarded: settings of git, the editor or the harness itself.");
    return bad || OK;
  }
  if (ctx.attended && (tool === "WebFetch" || tool === "WebSearch")) return OK;
  if (tool === "WebFetch")
    return typeof i.url === "string" && isLocalUrl(i.url)
      ? OK
      : ask(`It reads a page on the internet: ${short(String(i.url || "?"), 60)}`);
  if (tool === "WebSearch") return ask("It searches the web.");
  if (HARMLESS_TOOLS.has(tool) || tool.startsWith("mcp__archmarshal__")) return OK;
  if (tool.startsWith("mcp__")) return ask(`It uses a tool of another server (${short(tool.slice(5), 50)}).`);
  return ask(`It uses a tool this mode doesn't know (${short(tool, 40)}).`);
}
