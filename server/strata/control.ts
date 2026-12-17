// What the rest of Archmarshal asks of Strata: what runs, whether it may be stopped, stopping it, starting the model
// last run, and the model a chat needs, started when it isn't the one served.
import fs from "node:fs";
import { cardHeld, heldWords } from "../gamestate";
import { loadedLocal } from "../local";
import { readSettings } from "../store";
import { localPort, sameName, strataBin } from "./cli";
import { customOf, specOf } from "./customs";
import { launch } from "./launch";
import { chatsAtWork, installedModels, serving, strataUse, up, type Installed } from "./serving";
import { cache, live, stopServed, type Job } from "./state";
import { strataUpdate } from "./update";

/** The model Strata has loaded or is starting now (asked without starting anything); empty: none. */
export async function strataNow(): Promise<string[]> {
  const job = live.job?.phase === "running" ? live.job : null;
  return job ? [job.id || job.model] : serving();
}
/** Why Strata's model can't be taken out now; "" when it can. */
export async function strataInUse(): Promise<string> {
  if (strataUpdate.running()) return "is being updated";
  if (live.job?.phase === "running") return "is just being started";
  return (await strataUse())?.busy || chatsAtWork() ? "is answering something" : "";
}
/** Stops the model Strata serves, and waits until it's out of memory. */
export async function stopStrata(): Promise<void> {
  const r = await stopServed();
  if (r.code !== 0 || (await up()))
    throw new Error((r.err || r.out).trim().slice(-300) || "Strata couldn't stop its model, so no other was loaded.");
}
/** Strata is answering right now (asked without starting anything). */
export const strataRunning = () => up();

/** The model is installed: starting it downloads nothing. */
export async function isHere(family: string, model: string): Promise<boolean> {
  const own = !family && customOf(model);
  if (own) return fs.existsSync(own.path);
  for (const m of await installedModels()) {
    if (m.problem) continue;
    const s = await specOf(m.id);
    if (sameName(s.model, model) && (!family || sameName(s.family, family))) return true;
  }
  return false;
}
/** Starts the model last run here, if Strata is installed and serves nothing. For the start of Archmarshal. */
export async function ensureStrata() {
  if (strataUpdate.running()) return;
  const [family, model] = readSettings().ai.strataModel.split("/");
  // (One that was taken away since would be downloaded again, gigabytes nobody asked for.)
  if (
    !model ||
    !(await isHere(family, model)) ||
    !localPort() ||
    !strataBin() ||
    live.job?.phase === "running" ||
    (await up()) ||
    (await loadedLocal()).length
  )
    return;
  if (cardHeld()) return;
  console.log(`Strata is installed but serves nothing; starting ${model}.`);
  launch(family, model, false);
}

// ---- Every installed model in the chat's menu, started when it's asked ---------------------------------------------------

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The installed models' names, for the chat's model menu: as last known, at once (asked again in the background
 *  when that's a while ago; the first time, waited for a moment at most). A model is served under this same name. */
export async function strataInstalled(): Promise<string[]> {
  if (!localPort() || !strataBin()) return [];
  const fresh = installedModels().catch(() => [] as Installed[]);
  const list = cache.installed?.models ?? (await Promise.race([fresh, pause(2500).then(() => [] as Installed[])]));
  return list.filter((m) => !m.problem).map((m) => m.id);
}

/** Before a request to Strata: the model it's for is the one served, started first when it isn't (Strata serves one
 *  at a time: after it was stopped for being unused, or when another model was picked in a chat). A model that's
 *  answering somebody is let finish before it's replaced. Throws when it can't be started, or the start is cancelled. */
export async function strataReady(model: string, signal?: AbortSignal): Promise<void> {
  if (!localPort() || !strataBin()) return;
  const until = Date.now() + 20 * 60_000;
  let started: Job | null = null,
    anyModel = false;
  for (;;) {
    if (signal?.aborted) throw new Error("Stopped");
    if (Date.now() > until)
      throw new Error(`Strata didn't get to start ${model} in 20 minutes. Look at Settings → Local models → Strata.`);
    if (strataUpdate.running()) {
      await strataUpdate.settled(signal);
      continue;
    }
    if (live.job?.phase === "running") {
      await pause(1000);
      continue;
    }
    let names = await serving();
    if (!names.length && (await up())) names = await serving(6000);
    if (names.some((n: string) => sameName(n, model))) return;
    // (A game has the card: nothing is loaded beside it unless the person says so.)
    if (cardHeld() && !names.length) throw new Error(heldWords(model));
    // (Something else, another copy of Archmarshal say, is starting a model this very moment: it's waited for, and asked
    // if it's this one. Before, the chat failed with "A model is already running", 2026-12-14.)
    if (
      started &&
      !names.length &&
      started.error !== "Cancelled" &&
      /already running/i.test(`${started.error} ${started.log.join(" ")}`) &&
      Date.now() - started.started < 5 * 60_000
    ) {
      await pause(2000);
      continue;
    }
    if (started && !(anyModel && names.length))
      throw new Error(
        started.error === "Cancelled"
          ? `Starting ${model} was cancelled.`
          : `Strata couldn't start ${model}: ${started.error || "it stopped again"}. Look at Settings → Local models → Strata.`,
      );
    const known = (await installedModels()).find((m) => sameName(m.id, model) && !m.problem);
    // (A name from before, or a model started outside these settings: whatever is served answers.)
    if (names.length && !known) return;
    if (!known) {
      const [family, last] = readSettings().ai.strataModel.split("/");
      if (!last || !(await isHere(family, last)))
        throw new Error("Strata serves no model. Start one under Settings → Local models → Strata.");
      launch(family, last, false);
      anyModel = true;
    } else {
      if (names.length && (await strataUse())?.busy) {
        await pause(2000);
        continue;
      }
      const spec = await specOf(known.id);
      console.log(`Strata: starting ${known.id} for a chat${names.length ? ` (in place of ${names[0]})` : ""}.`);
      launch(spec.family, spec.model, names.length > 0, known.id);
    }
    started = live.job;
  }
}
