// The one gate an added app's request for a model goes through (share.ts hands out the addresses; main.ts has the
// routes). Two models at once on this computer don't fit the graphics card and can bring the computer down, and the
// model servers don't know of each other: Strata keeps its model loaded while Ollama loads another at a request. So an
// app asks here first, and Archmarshal's own chats do too: the model that was picked takes the place of the one that is
// loaded, once that one is out and only when a person asked for an answer. Work that starts by itself changes nothing.
import { askModel, findModel, isLocalUrl, listModels, providers, type Answer } from "./ai";
import { ensureOllama, ollamaUpdate } from "./ollama";
import { cardHeld, heldWords } from "./gamestate";
import { readSettings } from "./store";
import { runStates } from "./runs";
import { APP_LEVEL } from "./share";
import { stopStrata, strataInUse, strataNow, strataReady } from "./strata";
import type { ModelInfo, ModelMessage, Provider } from "../shared/types";
import type { ToolDef } from "./ai";

/** Another model is loaded and stays: the one asked for wasn't. */
export class LocalBusy extends Error {}

interface Loaded {
  providerId: string;
  provider: string;
  model: string;
}
const same = (a: string, b: string) =>
  a.toLowerCase().replace(/:latest$/, "") === b.toLowerCase().replace(/:latest$/, "");
const getJson = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(1500) }).then(
    (r) => (r.ok ? r.json() : null),
    () => null,
  ) as Promise<any>;

/** Models let in a moment ago, which their server may not list as loaded yet. */
const letIn = new Map<string, { at: number; it: Loaded }>();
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

let turn: Promise<unknown> = Promise.resolve();
/** Before a model on this computer is asked: whatever else is loaded is taken out first, so there is only ever one.
 *  Throws LocalBusy when the loaded one is at work, or when nobody asked for this just now (`auto`: work that starts by
 *  itself never changes what is loaded). One request is looked at at a time, so two that come together can't both load. */
export async function roomFor(provider: Provider, model: string, auto = false): Promise<void> {
  if (!provider.local) return;
  // (Ollama being updated is closed and started again: a request waits for that, work of its own doesn't.)
  if (provider.kind === "ollama" && ollamaUpdate.running()) {
    if (auto) throw new LocalBusy("Ollama is being updated.");
    await ollamaUpdate.settled();
  }
  const mine = turn.then(async () => {
    const isMine = (l: Loaded) => l.providerId === provider.id && same(l.model, model);
    if (
      provider.kind === "ollama" &&
      ((await getJson(`${provider.baseUrl}/api/ps`))?.models || []).some((m: any) => same(String(m?.name || ""), model))
    )
      return;
    const loaded = await loadedLocal(),
      others = loaded.filter((l) => !isMine(l));
    if (cardHeld() && !loaded.some(isMine)) throw new LocalBusy(heldWords(model));
    for (const l of others) {
      const why = auto ? "is loaded, and only one model at a time is" : await inUse(l);
      if (why)
        throw new LocalBusy(
          `${l.model} (${l.provider}) ${why}, so ${model} wasn't loaded.${auto ? "" : " Try again when it's done, or pick that one."}`,
        );
    }
    // (Strata takes its own model out when it starts another.)
    for (const l of others) if (!(provider.id === "strata" && l.providerId === "strata")) await unload(l);
    if (!loaded.some(isMine))
      letIn.set(`${provider.id}::${model}`, {
        at: Date.now(),
        it: { providerId: provider.id, provider: provider.name, model },
      });
  });
  turn = mine.catch(() => {});
  await mine;
}

/** Strata is about to load a model (whoever asked): the other servers' models are taken out first. */
export async function roomForStrata(): Promise<void> {
  for (const l of await loadedLocal()) {
    if (l.providerId === "strata") continue;
    const why = await inUse(l);
    if (why) throw new LocalBusy(`${l.model} (${l.provider}) ${why}. Try again when it's done.`);
    await unload(l);
  }
}

/** Gets a model ready for an app that is about to ask it. */
export async function readyForApp(
  provider: Provider,
  model: string,
  signal?: AbortSignal,
  auto = false,
): Promise<void> {
  if (!provider.local) return;
  await roomFor(provider, model, auto);
  try {
    if (provider.id === "strata") await strataReady(model, signal);
    else if (provider.kind === "ollama" && !(await ensureOllama()))
      throw new Error("Ollama isn't running. Start it under Settings → Local models.");
  } catch (e) {
    letIn.delete(`${provider.id}::${model}`);
    throw e;
  }
}

/** The provider a server's address belongs to: apps that talk to a server themselves know it by that. */
export function providerAt(base: string): Provider | null {
  const bare = (u: string) => u.replace(/\/+$/, "").replace(/\/v1$/, "").replace("//localhost", "//127.0.0.1");
  return providers().find((p) => p.baseUrl && bare(p.baseUrl) === bare(base)) || null;
}

/** GET /api/share/models: every model the chat's own menu has, with the server it answers at (for a local one), and the
 *  one an app should use unless the person picks another: the loaded one, else the one new chats start with. */
export async function modelsForApp() {
  const [{ models }, loaded] = await Promise.all([listModels(), loadedLocal()]),
    known = new Map(providers().map((p) => [p.id, p]));
  const isLoaded = (m: ModelInfo) =>
    loaded.some((l) => m.id.startsWith(`${l.providerId}::`) && same(l.model, m.id.slice(l.providerId.length + 2)));
  const list = models.map((m) => {
    const p = known.get(m.providerId);
    return {
      id: m.id,
      name: m.name,
      provider: m.provider,
      providerId: m.providerId,
      place: m.place,
      local: m.local,
      loaded: isLoaded(m),
      tools: m.tools,
      vision: m.vision,
      ...(m.thinking ? { thinking: m.thinking } : {}),
      ...(p && p.place !== "online" && !p.apiKey ? { kind: p.kind, url: p.baseUrl.replace(/\/v1$/, "") } : {}),
    };
  });
  const wanted = readSettings().ai.defaultModel;
  return {
    thinking: APP_LEVEL[readSettings().ai.strataEffort],
    models: list,
    current: (list.find((m) => m.loaded) || list.find((m) => m.id === wanted))?.id || "",
  };
}

/** POST /api/share/ready: an app is about to ask a model itself ({ model } as the list names it, or { url, name }). */
export async function readyRequest(b: any, signal: AbortSignal) {
  const found = typeof b?.model === "string" ? findModel(b.model) : null;
  const provider = found?.provider || (typeof b?.url === "string" ? providerAt(b.url) : null),
    model = found?.model || String(b?.name || "");
  // (A server on this computer that isn't in the settings isn't the app's to use.)
  if (!provider || !model) {
    if (typeof b?.url === "string" && !isLocalUrl(b.url)) return;
    throw new Error("That model isn't one of those set up here.");
  }
  await readyForApp(provider, model, signal, b.auto === true);
}

/** POST /api/share/chat: one answer of any model of the list, asked here, so an app needs no keys and no model servers. */
export async function chatForApp(b: any, signal: AbortSignal): Promise<Answer & { thinking: string }> {
  const found = findModel(String(b?.model || ""));
  if (!found) throw new Error("That model isn't set up here (any more). Pick another.");
  const messages = (Array.isArray(b.messages) ? b.messages : []).filter(
    (m: any) => ["system", "user", "assistant", "tool"].includes(m?.role) && typeof m.content === "string",
  ) as ModelMessage[];
  const tools = (Array.isArray(b.tools) ? b.tools : [])
    .filter((t: any) => typeof t?.name === "string")
    .map((t: any): ToolDef => ({
      name: t.name,
      description: String(t.description || ""),
      parameters: t.parameters || { type: "object", properties: {} },
    }));
  await readyForApp(found.provider, found.model, signal, b.auto === true);
  let thinking = "";
  const answer = await askModel({
    ...found,
    messages,
    tools,
    signal,
    onText: () => {},
    onThinking: (d) => {
      thinking += d;
    },
  });
  return { ...answer, thinking };
}
