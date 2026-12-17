// Asking Ollama: fill in the middle where the model can, else a chat prompt; a model that isn't loaded is only loaded
// when the person allowed it.
import { roomFor } from "../../local";
import { readSettings } from "../../store";
import { auth, chatMessages, failed, post, type Job } from "./request";
import { Bad, SIZES } from "./settings";

/** Which Ollama models can't fill in the middle, or can't have their thinking switched off (found by asking once). */
export const noInsert = new Set<string>(),
  noThinkSwitch = new Set<string>();
export async function ollama(j: Job): Promise<string> {
  // (A suggestion comes by itself while typing: it never puts another model out.)
  await roomFor(j.provider, j.model, true);
  const p = j.provider,
    options = { num_predict: SIZES[j.size].tokens, temperature: 0.1, num_ctx: readSettings().ai.numCtx };
  if (!j.wake) {
    // (Asking Ollama for a model that isn't loaded loads it, which takes a while and the graphics card's memory: a
    // suggestion only does that when the person said it may.)
    const loaded: string[] = await fetch(`${p.baseUrl}/api/ps`, {
      headers: auth(p),
      signal: AbortSignal.any([j.signal, AbortSignal.timeout(1500)]),
    })
      .then((r) => r.json())
      .then(
        (d) =>
          (Array.isArray(d?.models) ? d.models : []).flatMap((m: any) => [
            String(m?.name || "").toLowerCase(),
            String(m?.model || "").toLowerCase(),
          ]),
        () => [],
      );
    const want = j.model.toLowerCase();
    if (!loaded.includes(want) && !loaded.includes(`${want}:latest`))
      throw new Bad(
        409,
        `Ollama doesn't have ${j.model} loaded right now, and a suggestion doesn't load a model. Use it in a chat first, or allow it under Settings → Code editor ("Start the model when it isn't running").`,
      );
  }
  if (!noInsert.has(j.model)) {
    // (An empty suffix would make it an ordinary prompt, answered in sentences: there's always one.)
    const res = await post(
      `${p.baseUrl}/api/generate`,
      p,
      { model: j.model, prompt: j.before, suffix: j.after || "\n", stream: false, options },
      j.signal,
    );
    if (res.ok) return String((await res.json())?.response || "");
    const why = await failed(res);
    if (!/does not support (insert|generate)|suffix/i.test(why)) throw new Error(why);
    noInsert.add(j.model);
  }
  for (;;) {
    const think = noThinkSwitch.has(j.model) ? {} : { think: false };
    const res = await post(
      `${p.baseUrl}/api/chat`,
      p,
      { model: j.model, messages: chatMessages(j), stream: false, ...think, options },
      j.signal,
    );
    if (res.ok) return String((await res.json())?.message?.content || "");
    const why = await failed(res);
    if ("think" in think && /think/i.test(why)) {
      noThinkSwitch.add(j.model);
      continue;
    }
    throw new Error(why);
  }
}
