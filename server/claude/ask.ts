// One answer from Claude Code: the CLI started with no tools of its own and no session, its text streamed as it comes,
// and the tool calls it wrote read out of the text (never shown).
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ModelMessage } from "../../shared/types";
import type { Answer, ToolDef } from "../ai";
import { findClaude, planEnv } from "./find";
import { OPEN, toolGuide, transcript } from "./prompt";
import { forgetPlanUsage } from "./usage";

interface Ask {
  model: string;
  messages: ModelMessage[];
  tools: ToolDef[];
  signal: AbortSignal;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
}

export function askClaude(a: Ask): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const bin = findClaude();
    if (!bin)
      return reject(
        new Error(
          "Claude Code wasn't found on this computer. Install it (claude.com/claude-code) and sign in, or set CLAUDE_BIN to its path.",
        ),
      );
    const system =
      a.messages
        .filter((m) => m.role === "system")
        .map((m) => m.content)
        .join("\n\n") + (a.tools.length ? toolGuide(a.tools) : "");
    const rest = a.messages.filter((m) => m.role !== "system"),
      last = rest.at(-1);
    // (The system prompt goes in a file: with the tools in it, it can be longer than a command line may be.)
    const file = path.join(os.tmpdir(), `portal-claude-${crypto.randomUUID()}.txt`);
    fs.writeFileSync(file, system || "You are a helpful assistant.");
    const args = [
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--tools",
      "",
      "--no-session-persistence",
      "--strict-mcp-config",
      "--system-prompt-file",
      file,
    ];
    if (a.model && a.model !== "default") args.push("--model", a.model);
    const child = spawn(bin, args, { cwd: os.tmpdir(), windowsHide: true, env: planEnv() });

    let buf = "",
      stderr = "",
      all = "",
      shown = 0,
      result: any = null,
      settled = false;
    const finish = (work: () => void) => {
      if (settled) return;
      settled = true;
      fs.rm(file, () => {});
      a.signal.removeEventListener("abort", stop);
      forgetPlanUsage();
      work();
    };
    const stop = () => {
      child.kill();
      finish(() => reject(new Error("Cancelled")));
    };
    a.signal.addEventListener("abort", stop);
    /** What may be shown of the text so far: everything before a tool block, and not the start of one still arriving. */
    const show = () => {
      const at = all.indexOf(OPEN);
      let upTo = at >= 0 ? at : all.length;
      if (at < 0)
        for (let n = Math.min(OPEN.length - 1, all.length); n > 0; n--)
          if (OPEN.startsWith(all.slice(-n))) {
            upTo = all.length - n;
            break;
          }
      if (upTo > shown) {
        a.onText(all.slice(shown, upTo));
        shown = upTo;
      }
    };
    const line = (text: string) => {
      let ev: any;
      try {
        ev = JSON.parse(text);
      } catch {
        return;
      }
      if (ev.type === "result") {
        result = ev;
        return;
      }
      const d = ev.type === "stream_event" && ev.event?.type === "content_block_delta" ? ev.event.delta : null;
      if (d?.type === "thinking_delta" && d.thinking) a.onThinking(d.thinking);
      if (d?.type === "text_delta" && d.text) {
        all += d.text;
        show();
      }
    };
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        line(buf.slice(0, i));
        buf = buf.slice(i + 1);
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on("error", (e) => finish(() => reject(e)));
    child.on("close", (code) =>
      finish(() => {
        if (buf.trim()) line(buf);
        if (!result)
          return reject(
            new Error(
              `Claude Code stopped without answering (${code}): ${stderr.trim().split("\n").pop() || "is it signed in? Run “claude” in a terminal once."}`.slice(
                0,
                600,
              ),
            ),
          );
        if (result.is_error)
          return reject(new Error(String(result.result || "Claude Code returned an error").slice(0, 600)));
        // (Nothing streamed: the answer as the result gives it.)
        if (!all && typeof result.result === "string") {
          all = result.result;
          show();
        }
        const toolCalls: Answer["toolCalls"] = [];
        for (const m of all.matchAll(/<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/g)) {
          try {
            const c = JSON.parse(m[1]);
            if (typeof c?.name === "string" && a.tools.some((t) => t.name === c.name))
              toolCalls.push({
                id: crypto.randomUUID().slice(0, 8),
                name: c.name,
                args: c.args && typeof c.args === "object" ? c.args : {},
              });
          } catch {
            /* not a call: left out */
          }
        }
        const at = all.indexOf(OPEN);
        resolve({ text: (at >= 0 ? all.slice(0, at) : all).trim(), toolCalls });
      }),
    );
    child.stdin.on("error", () => {});
    const content = [
      ...(last?.role === "user" ? last.images || [] : []).map((i) => ({
        type: "image",
        source: { type: "base64", media_type: i.type, data: i.data },
      })),
      { type: "text", text: transcript(rest) },
    ];
    child.stdin.end(`${JSON.stringify({ type: "user", message: { role: "user", content } })}\n`);
  });
}
