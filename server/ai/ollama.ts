// Asking a model on an Ollama server, through its own API: the answer streams in, with its thinking and tool calls.
import crypto from "node:crypto";
import { readSettings } from "../store";
import { roomFor } from "../local";
import { auth, failure, lines } from "./http";
import type { Answer, Ask } from "./types";

/** Ollama models that can't have their thinking switched off (found by asking once, as in code/complete.ts). */
const noThinkOff = new Set<string>();

export async function askOllama(a: Ask): Promise<Answer> {
  const messages = a.messages.map((m) =>
    m.role === "assistant" && m.toolCalls?.length
      ? {
          role: "assistant",
          content: m.content,
          tool_calls: m.toolCalls.map((c) => ({ function: { name: c.name, arguments: c.args } })),
        }
      : m.role === "tool"
        ? { role: "tool", content: m.content, tool_name: m.toolName }
        : { role: m.role, content: m.content, ...(m.images?.length ? { images: m.images.map((i) => i.data) } : {}) },
  );
  await roomFor(a.provider, a.model);
  const send = (noThink: boolean) =>
    fetch(`${a.provider.baseUrl}/api/chat`, {
      method: "POST",
      signal: a.signal,
      headers: { "Content-Type": "application/json", ...auth(a.provider) },
      body: JSON.stringify({
        model: a.model,
        messages,
        stream: true,
        options: { num_ctx: readSettings().ai.numCtx },
        ...(a.tools.length ? { tools: a.tools.map((t) => ({ type: "function", function: t })) } : {}),
        ...(noThink ? { think: false } : {}),
      }),
    });
  const quiet = a.noThink || (a.level || readSettings().ai.strataEffort) === "off";
  let res = await send(quiet && !noThinkOff.has(a.model));
  if (!res.ok && quiet && !noThinkOff.has(a.model)) {
    // (A model that can't have its thinking switched off says so: left as it is from then on.)
    const why = await res
      .clone()
      .text()
      .catch(() => "");
    if (/think/i.test(why)) {
      noThinkOff.add(a.model);
      res = await send(false);
    }
  }
  if (!res.ok) await failure(res);
  const out: Answer = { text: "", toolCalls: [] };
  for await (const line of lines(res)) {
    let d: any;
    try {
      d = JSON.parse(line);
    } catch {
      continue;
    }
    if (d.error) throw new Error(String(d.error));
    const m = d.message || {};
    if (m.thinking) a.onThinking(m.thinking);
    if (m.content) {
      out.text += m.content;
      a.onText(m.content);
    }
    for (const c of m.tool_calls || []) {
      if (c?.function?.name)
        out.toolCalls.push({
          id: crypto.randomUUID().slice(0, 8),
          name: c.function.name,
          args: typeof c.function.arguments === "object" && c.function.arguments ? c.function.arguments : {},
        });
    }
    // It stopped because its context was full, before a word of the answer: it thought the room away (seen with a
    // skill's text in a 16,384-token context). Said, not shown as an empty answer.
    if (d.done && d.done_reason === "length" && !out.text.trim() && !out.toolCalls.length) {
      throw new Error(
        `${a.model} used up its room (${readSettings().ai.numCtx.toLocaleString()} tokens of context) thinking and never got to the answer. Give it more under Settings → Chat → Context for Ollama models, then ask again.`,
      );
    }
  }
  return out;
}
