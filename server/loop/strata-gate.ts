// The loop and Strata, the model on this computer: started when it isn't, waited for while it crawls, watched while
// the builder's turn runs (and restarted when it stops moving).
import type { LoopRound } from "../../shared/loop";
import { ports } from "../share";
import { readSettings } from "../store";
import { strataReady } from "../strata";
import { BUS_MB, pause, SLOW_TOK, type Entry } from "./base";
import { note, save, set } from "./state";

/** Strata's own figures (what it's at, how fast, the bus); null: it doesn't answer. */
export async function metrics(): Promise<any> {
  return fetch(`${readSettings().ai.strataUrl}/metrics`, { signal: AbortSignal.timeout(1500) }).then(
    (r) => (r.ok ? r.json() : null),
    () => null,
  );
}
export const isStrata = (model: string) => model.startsWith("strata::");

/** A tiny request to Strata: how many tokens a second it writes right now (0: it didn't answer). */
async function probe(name: string, signal: AbortSignal): Promise<number> {
  const at = Date.now();
  try {
    const res = await fetch(`${readSettings().ai.strataUrl}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.any([signal, AbortSignal.timeout(180_000)]),
      body: JSON.stringify({
        model: name,
        stream: false,
        max_tokens: 64,
        messages: [{ role: "user", content: "Count from 1 to 40, the numbers only." }],
      }),
    });
    const d: any = await res.json(),
      n = Number(d?.usage?.completion_tokens) || 0;
    const said = Number((await metrics())?.requests?.[0]?.decode_tok_s) || 0;
    return said || (n ? n / Math.max(0.5, (Date.now() - at) / 1000) : 0);
  } catch {
    return 0;
  }
}

/** Before a call to a Strata model: it's there (started when it isn't), and it isn't crawling; while it is, the loop
 *  holds: it waits 5, 10, 20, then 40 minutes at a time, and tries a tiny request after each. */
export async function strataGate(e: Entry, model: string) {
  if (!isStrata(model)) return;
  const signal = e.ctrl!.signal,
    name = model.slice("strata::".length);
  if (!(await metrics())) {
    set(e, "holding", "The local model isn't running: it is being started.");
    await strataReady(name, signal);
    if (!(await metrics())) throw new Error("Strata isn't answering");
  }
  for (let i = 0; e.crawl; i++) {
    const mins = Math.min(40, 5 * 2 ** i);
    set(e, "holding", `${e.crawl} It waits ${mins} minutes, then tries again.`);
    await pause(mins * 60_000, signal);
    const tok = await probe(name, signal);
    if (tok >= SLOW_TOK) delete e.crawl;
    else
      e.crawl =
        tok > 0
          ? `The local model still crawls (${Math.round(tok)} tokens a second): the graphics card is busy with something else.`
          : "The local model doesn't answer.";
  }
}

/** Watches Strata while the builder's turn runs: whether it crawls (said after the turn, which is let finish), and
 *  whether it has stopped moving altogether (restarted, once an hour at most). */
export function strataWatch(e: Entry, r: LoopRound): () => Promise<void> {
  let slowSince = 0,
    busHigh = 0,
    got = 0,
    movedAt = Date.now();
  return async () => {
    const m = await metrics(),
      live = m?.live;
    if (!live) return;
    const now = Date.now(),
      busy = !!live.state && live.state !== "idle",
      gen = Number(live.generated) || 0,
      tok = Number(live.tok_s) || 0,
      bus = Number(m.hardware?.gpu_pcie_rx_mb) || 0;
    const writing = busy && gen >= 16 && tok > 0;
    if (writing && tok < SLOW_TOK) slowSince ||= now;
    else if (writing) slowSince = 0;
    if (writing && bus > BUS_MB) busHigh++;
    else if (writing) busHigh = 0;
    if (slowSince && now - slowSince >= 60_000)
      e.crawl = `The local model crawls (${Math.round(tok)} tokens a second): the graphics card is busy with something else.`;
    else if (busHigh >= 6)
      e.crawl = `The local model crawls: its memory is being moved over the bus (${(bus / 1000).toFixed(1)} GB a second), the graphics card being busy with something else.`;
    else if (writing && tok >= SLOW_TOK && bus <= BUS_MB) delete e.crawl;
    const read = (Number(live.prompt_read) || 0) + gen;
    if (!busy || read > got) {
      got = busy ? read : 0;
      movedAt = now;
    } else if (now - movedAt > 5 * 60_000) {
      movedAt = now;
      if (now - (e.mine.strataRestart || 0) < 60 * 60_000) {
        e.crawl ||= "The local model hasn't moved for 5 minutes.";
        return;
      }
      // (Started again by the settings' own restart, which lays the model out anew on the memory that's free now.)
      e.mine.strataRestart = now;
      note(r, "the local model didn't move for 5 minutes and was started again");
      save(e);
      void fetch(`http://127.0.0.1:${ports.api}/api/strata/restart`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal: AbortSignal.timeout(20_000),
      }).catch(() => {});
    }
  };
}
