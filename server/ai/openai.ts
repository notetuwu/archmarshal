// Asking a model through the OpenAI chat API (Strata, other local servers, the services with a key): the answer
// streams in, with its thinking and the tool calls pieced together.
import crypto from "node:crypto";
import { readSettings } from "../store";
import { strataReady } from "../strata";
import { countGemini } from "../usage";
import { auth, failure, lines } from "./http";
import type { Answer, Ask } from "./types";

export async function askOpenAi(a: Ask): Promise<Answer> {
  const effort = a.level || readSettings().ai.strataEffort;
  const messages = a.messages.map((m) =>
    m.role === "assistant" && m.toolCalls?.length
      ? {
          role: "assistant",
          content: m.content || null,
          tool_calls: m.toolCalls.map((c) => ({
            id: c.id,
            type: "function",
            function: { name: c.name, arguments: JSON.stringify(c.args) },
          })),
        }
      : m.role === "tool"
        ? { role: "tool", tool_call_id: m.toolCallId, content: m.content }
        : m.images?.length
          ? {
              role: m.role,
              content: [
                { type: "text", text: m.content },
                ...m.images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.type};base64,${i.data}` } })),
              ],
            }
          : { role: m.role, content: m.content },
  );
  // (Strata serves one model at a time: the one this is for is started first when it isn't the one running.)
  if (a.provider.id === "strata") await strataReady(a.model, a.signal);
  const res = await fetch(`${a.provider.baseUrl}/chat/completions`, {
    method: "POST",
    signal: a.signal,
    headers: { "Content-Type": "application/json", ...auth(a.provider) },
    body: JSON.stringify({
      model: a.model,
      messages,
      stream: true,
      ...(a.tools.length ? { tools: a.tools.map((t) => ({ type: "function", function: t })) } : {}),
      // (Strata answers a request without sampling settings at the model card's temperature of 1.0, and its release
      // notes say a reply then sometimes skips a tool call: with tools, a lower one is asked for.)
      ...(a.provider.id === "strata" && a.tools.length ? { temperature: 0.6 } : {}),
      // (Local servers are llama.cpp's kind: this keeps a thinking model from thinking when it was told not to,
      // as for code completion, code/complete.ts. Online services have no such switch.)
      ...(a.most ? { max_tokens: a.most } : {}),
      // (Strata is told the level with every request, so a change counts from the next message, without a new start.)
      ...((a.noThink || (a.provider.id === "strata" && effort === "off")) && a.provider.place !== "online"
        ? { chat_template_kwargs: { enable_thinking: false } }
        : a.provider.id === "strata"
          ? { reasoning_effort: effort }
          : {}),
    }),
  });
  // (A Gemini key's requests a day are limited per model, and Google doesn't say how many were made: counted here.)
  if (a.provider.cloud === "gemini" && res.ok) countGemini(a.model);
  if (!res.ok) await failure(res);
  const out: Answer = { text: "", toolCalls: [] };
  const calls: { id: string; name: string; args: string }[] = [];
  for await (const line of lines(res)) {
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (data === "[DONE]") break;
    let d: any;
    try {
      d = JSON.parse(data);
    } catch {
      continue;
    }
    if (d.error) throw new Error(d.error.message || String(d.error));
    const delta = d.choices?.[0]?.delta || {};
    const thought = delta.reasoning_content || delta.reasoning;
    if (typeof thought === "string" && thought) a.onThinking(thought);
    if (typeof delta.content === "string" && delta.content) {
      out.text += delta.content;
      a.onText(delta.content);
    }
    for (const c of delta.tool_calls || []) {
      const slot = (calls[c.index ?? 0] ||= { id: "", name: "", args: "" });
      if (c.id) slot.id = c.id;
      if (c.function?.name) slot.name += c.function.name;
      if (c.function?.arguments) slot.args += c.function.arguments;
    }
  }
  for (const c of calls.filter((c) => c?.name)) {
    let args: Record<string, unknown> = {};
    try {
      args = JSON.parse(c.args || "{}");
    } catch {
      /* left empty: the tool says what's missing */
    }
    out.toolCalls.push({ id: c.id || crypto.randomUUID().slice(0, 8), name: c.name, args });
  }
  return out;
}
