// The models that take this computer's memory now (Strata's, Ollama's, LM Studio's, and those let in a moment ago),
// whether one is at work, and taking one out of memory.
import { providers } from "../ai";
import { runStates } from "../runs";
import { stopStrata, strataInUse, strataNow } from "../strata";

/** Another model is loaded and stays: the one asked for wasn't. */
export class LocalBusy extends Error {}

export interface Loaded {
  providerId: string;
  provider: string;
  model: string;
}
export const same = (a: string, b: string) =>
  a.toLowerCase().replace(/:latest$/, "") === b.toLowerCase().replace(/:latest$/, "");
export const getJson = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(1500) }).then(
    (r) => (r.ok ? r.json() : null),
    () => null,
  ) as Promise<any>;

/** Models let in a moment ago, which their server may not list as loaded yet. */
export const letIn = new Map<string, { at: number; it: Loaded }>();
const LET_IN_MS = 60_000;

/** The models that take this computer's memory now: what Strata serves or is starting, what Ollama and LM Studio have
 *  loaded. (Embedding models are small and don't count.) */
export async function loadedLocal(): Promise<Loaded[]> {
  const out: Loaded[] = [];
  await Promise.all(
    providers()
      .filter((p) => p.local)
      .map(async (p) => {
        const add = (names: unknown[]) => {
          for (const n of names)
            if (typeof n === "string" && n && !/embed/i.test(n))
              out.push({ providerId: p.id, provider: p.name, model: n });
        };
        if (p.id === "strata") add(await strataNow());
        else if (p.kind === "ollama")
          add(((await getJson(`${p.baseUrl}/api/ps`))?.models || []).map((m: any) => m?.name));
        else if (p.id === "lmstudio")
          add(
            ((await getJson(`${p.baseUrl.replace(/\/v1$/, "")}/api/v0/models`))?.data || [])
              .filter((m: any) => m?.state === "loaded")
              .map((m: any) => m?.id),
          );
      }),
  );
  for (const [key, { at, it }] of letIn) {
    // (Once its server lists it, the server is believed: stopped there, it's gone here too.)
    if (Date.now() - at > LET_IN_MS || out.some((l) => l.providerId === it.providerId && same(l.model, it.model)))
      letIn.delete(key);
    else out.push(it);
  }
  return out;
}

/** Why the model that's loaded can't be taken out now; "" when it can. */
export async function inUse(l: Loaded): Promise<string> {
  if ([...letIn.values()].some(({ it }) => it.providerId === l.providerId && same(it.model, l.model)))
    return "is just being loaded for something else";
  if (l.providerId === "strata") return strataInUse();
  return runStates().some(
    (r) => (r.state === "working" || r.state === "waiting") && r.model?.startsWith(`${l.providerId}::`),
  )
    ? "is answering one of your chats"
    : "";
}

/** Takes a model out of memory, and waits until it's out. */
export async function unload(l: Loaded) {
  letIn.delete(`${l.providerId}::${l.model}`);
  if (l.providerId === "strata") return stopStrata();
  const p = providers().find((x) => x.id === l.providerId);
  if (p?.kind !== "ollama")
    throw new LocalBusy(
      `${l.model} is loaded in ${l.provider}. Unload it there first: two models at once don't fit the graphics card.`,
    );
  // (Ollama lets go of it once it has answered what it's at.)
  await fetch(`${p.baseUrl}/api/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: l.model, keep_alive: 0 }),
    signal: AbortSignal.timeout(60_000),
  }).catch(() => {});
  for (let i = 0; i < 60; i++) {
    const ps = await getJson(`${p.baseUrl}/api/ps`);
    if (!ps || !(ps.models || []).some((m: any) => same(String(m?.name || ""), l.model))) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new LocalBusy(
    `${l.model} (${l.provider}) is still at work, so nothing else was loaded beside it. Try again when it's done.`,
  );
}
