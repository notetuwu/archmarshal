// Talking to the harness during a turn: a line written to it, a message of ours handed to the model, a question
// about itself (control), and a step shown to the page.
import crypto from "node:crypto";
import type { CodeStep } from "../../../../shared/code";
import type { Queued } from "../../../../shared/projects";
import type { Turn } from "./state";

export const write = (t: Turn, o: object) => {
  try {
    t.child.stdin.write(`${JSON.stringify(o)}\n`);
  } catch {
    /* it's gone */
  }
};

export const show = (t: Turn, step: CodeStep) => t.r.send({ type: "code", part: step });

export const say = (t: Turn, content: object[], q: Queued | null) => {
  const uuid = crypto.randomUUID();
  t.sent.set(uuid, q);
  t.untaken.add(uuid);
  write(t, { type: "user", message: { role: "user", content }, uuid });
};

export const pictures = (images: { type: string; data: string }[] | undefined) =>
  (images || []).map((i) => ({ type: "image", source: { type: "base64", media_type: i.type, data: i.data } }));

/** Asks the harness something about itself; its answer, or null when none comes. */
export const control = (t: Turn, request: object, wait = 5000): Promise<any> =>
  new Promise((answer) => {
    const id = crypto.randomUUID();
    const timer = setTimeout(() => {
      t.asks.delete(id);
      answer(null);
    }, wait);
    t.asks.set(id, (said) => {
      clearTimeout(timer);
      t.asks.delete(id);
      answer(said);
    });
    write(t, { type: "control_request", request_id: id, request });
  });
