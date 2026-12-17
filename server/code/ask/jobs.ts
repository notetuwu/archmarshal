// Answers being written: one started per question, read in pieces as it grows (poll), stopped when nobody asks after
// it, forgotten a while after it ends.
import crypto from "node:crypto";
import { askModel, findModel } from "../../ai";
import { keptAway } from "../kept-away";
import { Bad, KEEP, PATIENCE, UNWATCHED } from "./common";
import { aboutOf, messagesOf } from "./prompt";

// ---- Answers being written ----
export interface Job {
  text: string;
  done: boolean;
  error: string;
  thinking: boolean;
  ctrl: AbortController;
  seen: number;
  ended: number;
  wake: Set<() => void>;
}
export const jobs = new Map<string, Job>();
export const wake = (j: Job) => {
  for (const f of [...j.wake]) f();
};
setInterval(() => {
  const now = Date.now();
  for (const [id, j] of jobs) {
    if (j.done && now - j.ended > KEEP) jobs.delete(id);
    else if (!j.done && now - j.seen > UNWATCHED) j.ctrl.abort();
  }
}, 10_000).unref();

export function why(e: unknown, found: NonNullable<ReturnType<typeof findModel>>): string {
  const msg = String((e as Error)?.message || e),
    name = found.provider.name;
  if ((e as Error)?.name === "TimeoutError" || /timed? ?out/i.test(msg))
    return `${found.model} took longer than ${PATIENCE / 60_000} minutes. Ask again, or pick a quicker model.`;
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ECONNRESET/i.test(msg))
    return found.provider.place === "network"
      ? `${name} isn't answering: is that computer on?`
      : `${name} doesn't answer${found.provider.local ? ": start it, or pick another model" : ""}.`;
  return `${name} gave no answer: ${msg.slice(0, 300)}`;
}

export function start(b: any): { id: string } {
  const id0 = typeof b?.model === "string" ? b.model : "";
  if (!id0) throw new Bad(400, "Pick a model first: the menu beside Send.");
  const found = findModel(id0);
  if (!found)
    throw new Bad(
      400,
      `The model picked here (${id0.slice(id0.indexOf("::") + 2)}) isn't there any more. Pick another one.`,
    );
  const about = aboutOf(b);
  if (keptAway(about.root, about.rel))
    throw new Bad(403, "This file is kept from the model (the project's settings), so nothing of it is sent.");
  const messages = messagesOf(about, b);
  const id = crypto.randomUUID(),
    ctrl = new AbortController(),
    timeout = AbortSignal.timeout(PATIENCE);
  const j: Job = {
    text: "",
    done: false,
    error: "",
    thinking: false,
    ctrl,
    seen: Date.now(),
    ended: 0,
    wake: new Set(),
  };
  jobs.set(id, j);
  void (async () => {
    try {
      await askModel({
        ...found,
        messages,
        tools: [],
        signal: AbortSignal.any([ctrl.signal, timeout]),
        onText: (d) => {
          j.text += d;
          wake(j);
        },
        onThinking: () => {
          if (!j.thinking) {
            j.thinking = true;
            wake(j);
          }
        },
      });
      if (!j.text.trim()) j.error = `${found.model} gave an empty answer. Ask again, or pick another model.`;
    } catch (e) {
      if (!ctrl.signal.aborted)
        j.error = why(timeout.aborted ? Object.assign(new Error("timed out"), { name: "TimeoutError" }) : e, found);
    } finally {
      j.done = true;
      j.ended = Date.now();
      wake(j);
    }
  })();
  return { id };
}

export async function poll(id: string, at: number) {
  const j = jobs.get(id);
  if (!j) throw new Bad(404, "That answer isn't there any more (the server may have started again). Ask once more.");
  j.seen = Date.now();
  if (j.text.length <= at && !j.done) {
    await new Promise<void>((ok) => {
      const done = () => {
        clearTimeout(t);
        j.wake.delete(done);
        ok();
      };
      const t = setTimeout(done, 12_000);
      j.wake.add(done);
    });
  }
  j.seen = Date.now();
  return {
    text: j.text.slice(at),
    at: j.text.length,
    done: j.done,
    ...(j.thinking && !j.text ? { thinking: true } : {}),
    ...(j.error ? { error: j.error } : {}),
  };
}
