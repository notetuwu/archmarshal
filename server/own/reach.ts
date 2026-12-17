// How the models and settings tools (models.ts, settings.ts) reach the rest of Archmarshal: its own routes (asked over
// the loopback, so a route that reads a request body is used as the page uses it), the page of the chat that asks
// (through its turn's events), the model list, and the local model servers' state. One object, so a test puts stubs
// in its place (tests/own-settings.test.ts) and nothing of Strata or Ollama is started, stopped or asked.
import type { ChatEvent, ModelList } from "../../shared/types";
import { listModels } from "../ai";
import { runStates, tellTurn } from "../runs";
import { ports } from "../share";
import { readSettings } from "../store";

export interface Answer {
  status: number;
  body: any;
}

async function route(method: string, p: string, body?: unknown): Promise<Answer> {
  if (!ports.api) throw new Error("Archmarshal's server isn't listening yet.");
  const r = await fetch(`http://127.0.0.1:${ports.api}${p}`, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    // (Stopping Strata's model can take a few minutes: Strata waits for it to let go of the card.)
    signal: AbortSignal.timeout(240_000),
  });
  let got: any = null;
  try {
    got = await r.json();
  } catch {
    /* not JSON */
  }
  return { status: r.status, body: got };
}

/** What Ollama has loaded now (its /api/ps): never starts it. */
async function ollamaLoaded(): Promise<{ name: string; vram: number; size: number; context: number }[] | null> {
  try {
    const r = await fetch(`${readSettings().ai.ollamaUrl}/api/ps`, { signal: AbortSignal.timeout(1500) });
    if (!r.ok) return null;
    const d: any = await r.json();
    return (Array.isArray(d?.models) ? d.models : []).map((m: any) => ({
      name: String(m.name),
      vram: Number(m.size_vram) || 0,
      size: Number(m.size) || 0,
      context: Number(m.context_length) || 0,
    }));
  } catch {
    return null;
  }
}

/** The context Strata's served model runs with (0: none, or it doesn't say). Never starts it. */
const strataContext = () =>
  fetch(`${readSettings().ai.strataUrl}/health`, { signal: AbortSignal.timeout(800) })
    .then((r) => r.json())
    .then(
      (d: any) => Number(d?.max_context) || 0,
      () => 0,
    );

export const reach = {
  route,
  /** Tells the page of the chat that asks (its turn's events). False: no turn of it runs, so no page hears it. */
  tellPage: (chatId: string, ev: ChatEvent): boolean => tellTurn(chatId, ev),
  models: (): Promise<ModelList> => listModels(),
  /** What each chat is doing (which work with which model right now). */
  runs: () => runStates(),
  ollamaLoaded,
  strataContext,
};
