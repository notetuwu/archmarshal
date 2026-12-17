// The harness's output read line by line (lines.ts), and its end: the error it ended with in plain words, a session
// that isn't there any more (NoSession: run.ts starts afresh), or the turn's answer.
import { plainError } from "../models";
import { NoSession } from "../processes";
import { splitLines } from "../split-lines";
import { finish } from "./life";
import { line } from "./lines";
import type { Turn } from "./state";

/** Listens to the harness of a turn until it ends. */
export function listen(t: Turn) {
  const { r, child, resume, steps, how } = t;
  // (Decoded as a stream: a letter split between two chunks stays whole.)
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    t.buf = splitLines(t.buf, chunk, (text) => {
      if (!t.settled) line(t, text);
    });
  });
  child.stderr.on("data", (chunk) => {
    t.stderr = (t.stderr + chunk).slice(-4000);
  });
  child.stdin.on("error", () => {});
  child.on("error", (e) => finish(t, new Error(`Claude Code couldn't be started: ${e.message}`)));
  child.on("close", (code) => {
    if (t.buf.trim() && !t.settled) line(t, t.buf);
    const said =
      t.stderr
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !l.startsWith("[claude-code:"))
        .pop() || "";
    // (The session to go on with isn't there: said on its way out, or as the turn's result, depending on the version.)
    if (
      resume &&
      !steps.size &&
      /No conversation found|No message found with message\.uuid/i.test(
        `${t.stderr} ${t.result?.is_error ? JSON.stringify(t.result.errors || t.result.result || "") : ""}`,
      )
    )
      return finish(t, new NoSession());
    // (Stopped for going round in circles: said so, whatever the harness said of its end.)
    if (t.circled) return finish(t, new Error(t.circled));
    if (!t.result) {
      return finish(
        t,
        new Error(
          plainError(
            `Claude Code stopped without finishing (${code})${said ? `: ${said}` : how === "plan" ? ": is it signed in? Run “claude” in a terminal once." : "."}`,
            r.found,
          ),
        ),
      );
    }
    // (A turn can be marked as failed though it ended with the model's answer, seen after a helper was refused in plan
    // mode: an error is one whose words aren't the answer that was already written.)
    const told = typeof t.result.result === "string" ? t.result.result.trim() : "",
      written = r.parts.findLast((p) => p.type === "text");
    const answered = !!told && written?.type === "text" && written.text.trim().endsWith(told);
    if (t.result.is_error && !answered && !t.result.cut)
      return finish(
        t,
        new Error(
          plainError(
            String(
              t.result.result ||
                (Array.isArray(t.result.errors) && t.result.errors[0]) ||
                (t.result.subtype === "error_max_turns"
                  ? "It stopped after too many steps. Say “go on” to continue."
                  : `Claude Code stopped (${t.result.subtype || "error"}).`),
            ),
            r.found,
          ),
        ),
      );
    // (Nothing was written as an answer but the result has one.)
    if (
      typeof t.result.result === "string" &&
      t.result.result.trim() &&
      !r.parts.some((p) => p.type === "text" && p.text.trim())
    )
      r.grow("text", t.result.result);
    finish(t);
  });
}
