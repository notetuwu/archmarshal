// Summarizing a code chat's session now (the harness's own /compact), rather than when its context is full.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Chat, ContextUse } from "../../../shared/types";
import { findClaude } from "../../claude";
import { mcpFor } from "../mcp";
import { denySettings, scopeOf } from "../scope";
import type { CodeRun } from "./common";
import { contextOf } from "./context";
import { answerRoomOf, howOf, plainError, pointAt, reach } from "./models";
import { side } from "./processes";
import { systemFor, toolsFor } from "./prompts";
import { resultText } from "./step-text";

/** Summarizes a code chat's session now (the harness's own /compact, which the model writes), rather than when its
 *  context is full. `keep`: what the summary should hold on to, in the person's words. Says how full it is after. */
export async function compactCode(
  chat: Chat,
  found: CodeRun["found"],
  signal: AbortSignal,
  keep = "",
): Promise<{ context: ContextUse | null; summary: string; before: number; session: string }> {
  const bin = findClaude(),
    code = chat.code,
    how = howOf(found.provider);
  if (!bin || !how)
    throw new Error("This model can't work in a folder, so there is nothing of Claude Code's to summarize.");
  if (!code?.session) throw new Error("This chat hasn't worked in its folder yet: there is nothing to summarize.");
  await reach(found, signal);
  const { env, args: modelArgs } = pointAt(found),
    first = how === "plan" || how === "anthropic",
    local = how === "strata" || how === "ollama";
  // (Started as a turn is, so that what it counts afterwards is what a turn reads.)
  const mcp = mcpFor(chat.id),
    scope = scopeOf(chat, code.folder),
    deny = denySettings(scope),
    temp: string[] = [];
  const file = (name: string, o: object) => {
    const f = path.join(os.tmpdir(), `archmarshal-${name}-${crypto.randomUUID()}.json`);
    fs.writeFileSync(f, JSON.stringify(o));
    temp.push(f);
    return f;
  };
  const args = [
    "-p",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--verbose",
    "--strict-mcp-config",
    "--permission-mode",
    "default",
    "--tools",
    toolsFor(code.allow, first, local),
    "--append-system-prompt",
    systemFor(chat, code.allow, !!mcp, local, scope, answerRoomOf(found.provider)),
    ...modelArgs,
    ...(mcp ? ["--mcp-config", file("mcp", { mcpServers: { archmarshal: { type: "http", url: mcp.url } } })] : []),
    ...scope.extras.flatMap((e) => ["--add-dir", e.path]),
    ...(deny ? ["--settings", file("settings", deny)] : []),
    "--resume",
    code.session,
  ];
  return new Promise((resolve, reject) => {
    let summary = "",
      before = 0,
      session = code.session!,
      result: any = null,
      context: ContextUse | null = null,
      asked = false;
    try {
      side(
        bin,
        args,
        code.folder,
        env,
        signal,
        (ev, write, end) => {
          if (ev.type === "system" && ev.subtype === "init" && typeof ev.session_id === "string")
            session = ev.session_id;
          else if (ev.type === "system" && ev.subtype === "compact_boundary")
            before = Number(ev.compact_metadata?.pre_tokens ?? ev.compact_metadata?.preTokens) || 0;
          else if (ev.type === "user" && !summary) {
            // (What it keeps of the conversation: it hands that to the model as a message of the person's.)
            const text = typeof ev.message?.content === "string" ? ev.message.content : resultText(ev.message?.content);
            if (/^This session is being continued/i.test(text.trim())) summary = text.trim();
          } else if (ev.type === "control_response" && asked) {
            context = contextOf(ev.response?.subtype === "success" ? ev.response.response : null);
            end();
          } else if (ev.type === "control_request")
            write({
              type: "control_response",
              response: { subtype: "error", request_id: ev.request_id, error: "Not supported here." },
            });
          else if (ev.type === "result") {
            result = ev;
            asked = true;
            write({
              type: "control_request",
              request_id: crypto.randomUUID(),
              request: { subtype: "get_context_usage" },
            });
            setTimeout(end, 10_000).unref();
          }
        },
        (stderr) => {
          mcp?.done();
          for (const f of temp) fs.rm(f, () => {});
          if (signal.aborted) return reject(new Error("Stopped"));
          const said =
            stderr
              .split(/\r?\n/)
              .map((l) => l.trim())
              .filter((l) => l && !l.startsWith("[claude-code:"))
              .pop() || "";
          if (!result)
            return reject(
              new Error(plainError(`Claude Code stopped without summarizing${said ? `: ${said}` : "."}`, found)),
            );
          if (result.is_error)
            return reject(
              new Error(
                plainError(
                  String(
                    result.result ||
                      (Array.isArray(result.errors) && result.errors[0]) ||
                      "Claude Code couldn't summarize it.",
                  ),
                  found,
                ),
              ),
            );
          resolve({ context, summary, before, session });
        },
      ).write({
        type: "user",
        message: { role: "user", content: [{ type: "text", text: `/compact${keep.trim() ? ` ${keep.trim()}` : ""}` }] },
        uuid: crypto.randomUUID(),
      });
    } catch (e) {
      mcp?.done();
      for (const f of temp) fs.rm(f, () => {});
      reject(new Error(`Claude Code couldn't be started: ${(e as Error).message}`));
    }
  });
}
