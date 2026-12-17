// Asking a server of OpenAI's kind (Strata, llama.cpp, the online ones) and Claude.
import { askModel } from "../../ai";
import { roomFor } from "../../local";
import { strataReady } from "../../strata";
import { countGemini } from "../../usage";
import { auth, chatMessages, failed, post, type Job } from "./request";
import { Bad, SIZES } from "./settings";

/** Models that want their answer's length under OpenAI's newer name (and no temperature). */
export const newStyle = new Set<string>();
export async function openAi(j: Job): Promise<string> {
  const p = j.provider;
  if (p.id === "strata") {
    // (Strata serves one model at a time, and starting one takes a while and ends what the other is doing.)
    const served: string[] = await fetch(`${p.baseUrl}/models`, {
      headers: auth(p),
      signal: AbortSignal.any([j.signal, AbortSignal.timeout(1500)]),
    })
      .then((r) => r.json())
      .then(
        (d) => (Array.isArray(d?.data) ? d.data : []).map((m: any) => String(m?.id || "").toLowerCase()),
        () => [],
      );
    if (!served.includes(j.model.toLowerCase())) {
      if (!j.wake)
        throw new Bad(
          409,
          `Strata isn't running ${j.model} right now, and a suggestion doesn't start a model. Start it from a chat, or allow it under Settings → Code editor ("Start the model when it isn't running").`,
        );
      // (Starting takes longer than a suggestion waits: the model goes on starting, and the next one is answered.)
      await roomFor(p, j.model, true);
      try {
        await strataReady(j.model, j.signal);
      } catch (e) {
        throw j.signal.aborted ? new Bad(409, `Strata is starting ${j.model}: suggestions come once it's running.`) : e;
      }
    }
  }
  for (;;) {
    const room = newStyle.has(`${p.id}::${j.model}`)
      ? { max_completion_tokens: SIZES[j.size].tokens }
      : { max_tokens: SIZES[j.size].tokens, temperature: 0.1 };
    // (Local servers are llama.cpp's kind: this keeps a thinking model from using the room up before it answers.)
    const res = await post(
      `${p.baseUrl}/chat/completions`,
      p,
      {
        model: j.model,
        messages: chatMessages(j),
        stream: false,
        ...room,
        ...(p.place !== "online" ? { chat_template_kwargs: { enable_thinking: false } } : {}),
      },
      j.signal,
    );
    if (p.cloud === "gemini" && res.ok) countGemini(j.model);
    if (res.ok) {
      const d: any = await res.json(),
        c = d?.choices?.[0];
      const text = typeof c?.message?.content === "string" ? c.message.content : "";
      if (!text.trim() && c?.finish_reason === "length")
        throw new Error(
          `${j.model} thought until its room was used up and never answered. Pick a model that answers straight away for suggestions.`,
        );
      return text;
    }
    const why = await failed(res);
    if ("max_tokens" in room && /max_completion_tokens|temperature/i.test(why)) {
      newStyle.add(`${p.id}::${j.model}`);
      continue;
    }
    throw new Error(why);
  }
}

export async function claude(j: Job): Promise<string> {
  const a = await askModel({
    provider: j.provider,
    model: j.model,
    messages: chatMessages(j),
    tools: [],
    signal: j.signal,
    onText: () => {},
    onThinking: () => {},
  });
  return a.text;
}
