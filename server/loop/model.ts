// The model, asked directly by the loop (the plan, the judge): one answer, tried again when it fails, read as JSON.
import type { ModelMessage } from "../../shared/types";
import { askModel, findModel } from "../ai";
import { cutTo, Failed, pause, Stopped, type Entry } from "./base";
import { set } from "./state";

// ---- The model, asked directly (the plan, the judge) ---------------------------------------------------------------------

/** The first JSON object (or list) in what a model wrote, whatever it put around it. */
export function jsonIn(text: string): any {
  const t = text.replace(/```(?:json)?/gi, "");
  for (const [open, close] of [
    ["{", "}"],
    ["[", "]"],
  ]) {
    const from = t.indexOf(open),
      to = t.lastIndexOf(close);
    if (from >= 0 && to > from) {
      try {
        return JSON.parse(t.slice(from, to + 1));
      } catch {
        /* the other shape, or nothing */
      }
    }
  }
  return null;
}

/** Does something that needs the model, again when it fails: three tries with a short pause; then the loop holds (5, 10
 *  and 20 minutes) and tries after each; then it gives up. `failed` is told each failure. */
export async function attempts<T>(
  e: Entry,
  what: string,
  work: (n: number) => Promise<T>,
  failed: (n: number, why: string) => void = () => {},
): Promise<T> {
  const signal = e.ctrl!.signal;
  for (let n = 1; ; n++) {
    try {
      return await work(n);
    } catch (err) {
      if (signal.aborted || err instanceof Stopped) throw new Stopped();
      if (err instanceof Failed) throw err;
      const why = cutTo(String((err as Error)?.message || err), 240).replace(/[.\s]+$/, "");
      failed(n, why);
      if (n >= 6) throw new Failed(`${what} couldn't be reached for more than half an hour: ${why}`);
      if (n < 3) {
        await pause(20_000 * n, signal);
        continue;
      }
      const mins = [5, 10, 20][n - 3];
      set(e, "holding", `${what} doesn't answer (${why}). It tries again in ${mins} minutes.`);
      await pause(mins * 60_000, signal);
    }
  }
}

/** One answer of a model, to a question of the loop's own (nothing of the chat is in it). */
export async function ask(e: Entry, model: string, messages: ModelMessage[], minutes: number): Promise<string> {
  const found = findModel(model);
  if (!found)
    throw new Failed(`The model ${model || "(none)"} isn't there (any more). Pick another one for this loop.`);
  const answer = await askModel({
    ...found,
    messages,
    tools: [],
    signal: AbortSignal.any([e.ctrl!.signal, AbortSignal.timeout(minutes * 60_000)]),
    onText: () => {},
    onThinking: () => {},
  });
  if (!answer.text.trim()) throw new Error("it returned nothing");
  return answer.text;
}
