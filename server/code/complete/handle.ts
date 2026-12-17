// One suggestion asked for (a newer one with the same id drops the older), and the routes.
import { findModel } from "../../ai";
import { keptAway } from "../kept-away";
import { ollama } from "./ollama";
import { claude, openAi } from "./openai";
import type { Job } from "./request";
import { AFTER, Bad, BEFORE, PATIENCE, read, write, type Reply } from "./settings";
import { tidy } from "./tidy";

export const running = new Map<string, AbortController>();

export async function suggest(b: any): Promise<{ text: string; cancelled?: boolean }> {
  const s = read();
  const id = typeof b?.id === "string" && b.id.length <= 80 ? b.id : "";
  if (typeof b?.before !== "string" || typeof b?.after !== "string" || typeof b?.path !== "string")
    throw new Bad(400, "A suggestion needs the file's name and the text around the cursor.");
  if (!s.model) throw new Bad(400, "No model is picked for suggestions yet. Pick one under Settings → Code editor.");
  if (keptAway(b.root, b.rel))
    throw new Bad(403, "This file is kept from the model (the project's settings), so nothing of it is sent.");
  const found = findModel(s.model);
  if (!found)
    throw new Bad(
      400,
      `The model picked for suggestions (${s.model.slice(s.model.indexOf("::") + 2)}) isn't there any more. Pick another under Settings → Code editor.`,
    );
  // Whole lines at the far ends, so the model doesn't start in the middle of a word.
  let before = b.before.replace(/\r\n?/g, "\n"),
    after = b.after.replace(/\r\n?/g, "\n");
  if (before.length > BEFORE) {
    before = before.slice(-BEFORE);
    before = before.slice(before.indexOf("\n") + 1);
  }
  if (after.length > AFTER) {
    after = after.slice(0, AFTER);
    const nl = after.lastIndexOf("\n");
    if (nl > 0) after = after.slice(0, nl);
  }
  const ctrl = new AbortController();
  if (id) {
    running.get(id)?.abort();
    running.set(id, ctrl);
  }
  const job: Job = {
    ...found,
    name: b.path.slice(-300),
    language: typeof b.language === "string" ? b.language.slice(0, 60) : "",
    before,
    after,
    size: s.size,
    wake: s.wake,
    signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(PATIENCE)]),
  };
  try {
    const raw = await (found.provider.kind === "ollama"
      ? ollama(job)
      : found.provider.kind === "claude"
        ? claude(job)
        : openAi(job));
    return { text: tidy(raw, job) };
  } catch (e) {
    if (ctrl.signal.aborted) return { text: "", cancelled: true };
    if (e instanceof Bad) throw e;
    const msg = String((e as Error)?.message || e),
      name = found.provider.name;
    if ((e as Error)?.name === "TimeoutError" || /timed? ?out/i.test(msg))
      throw new Bad(
        504,
        `${found.model} took longer than ${PATIENCE / 1000} seconds. A smaller model suits suggestions better.`,
      );
    if (/fetch failed|ECONNREFUSED|ENOTFOUND/i.test(msg))
      throw new Bad(
        502,
        found.provider.place === "network"
          ? `${name} isn't answering: is that computer on?`
          : `${name} doesn't answer${found.provider.local ? `: start it, or pick another model under Settings → Code editor` : ""}.`,
      );
    throw new Bad(502, `${name} gave no suggestion: ${msg}`);
  } finally {
    if (id && running.get(id) === ctrl) running.delete(id);
  }
}

export async function handle(
  method: string,
  rest: string,
  _query: URLSearchParams,
  body: any,
  reply: Reply,
): Promise<boolean> {
  try {
    if (rest === "" && method === "GET") {
      reply(200, { settings: read() });
      return true;
    }
    if (rest === "" && method === "PUT") {
      reply(200, { settings: write(body) });
      return true;
    }
    if (rest === "" && method === "POST") {
      reply(200, await suggest(body));
      return true;
    }
    if (rest === "/cancel" && method === "POST") {
      if (typeof body?.id === "string") running.get(body.id)?.abort();
      reply(200, { ok: true });
      return true;
    }
  } catch (e) {
    reply(e instanceof Bad ? e.status : 500, { error: (e as Error).message });
    return true;
  }
  return false;
}
