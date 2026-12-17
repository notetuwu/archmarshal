// Making room for a model on this computer before it's asked: whatever else is loaded is taken out first, so there is
// only ever one, one request at a time.
import type { Provider } from "../../shared/types";
import { cardHeld, heldWords } from "../gamestate";
import { ensureOllama, ollamaUpdate } from "../ollama";
import { strataReady } from "../strata";
import { LocalBusy, type Loaded, getJson, inUse, letIn, loadedLocal, same, unload } from "./loaded";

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
