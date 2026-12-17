// Supertonic's model in its own thread: started when first needed, let go when idle for long, asked one piece at a time.
import { Worker } from "node:worker_threads";
import { kokoroBusy, letGoKokoro } from "../kokoro";
import { lib } from "../voice";
import { THREAD } from "./thread-code";
import { DIR, IDLE_MS, STEPS, THREADS } from "./voices";

let thread: Worker | null = null,
  runs = 0,
  idleTimer: NodeJS.Timeout | undefined;
const asked = new Map<
  number,
  { done: (r: { pcm: Float32Array; rate: number; ms: number }) => void; fail: (e: Error) => void }
>();

export function letGo() {
  if (!thread) return;
  const w = thread;
  thread = null;
  void w.terminate();
  for (const a of asked.values())
    a.fail(new Error("The speech model was let go (its files were removed or replaced)."));
  asked.clear();
}
export function idleSoon() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!asked.size) letGo();
    if (!kokoroBusy()) letGoKokoro();
  }, IDLE_MS);
  idleTimer.unref();
}

function model(): Worker {
  if (thread) return thread;
  const w = new Worker(THREAD, {
    eval: true,
    workerData: { ort: lib("ort"), dir: DIR, threads: THREADS, steps: STEPS },
  });
  const lost = (why: string) => {
    if (thread !== w) return;
    thread = null;
    for (const a of asked.values()) a.fail(new Error(why));
    asked.clear();
  };
  w.on("message", (m: any) => {
    if (m.type === "audio") {
      asked.get(m.id)?.done(m);
      asked.delete(m.id);
    } else if (m.type === "error" && m.id !== undefined) {
      asked.get(m.id)?.fail(new Error(m.error));
      asked.delete(m.id);
    } else if (m.type === "error")
      lost(`The speech model couldn't be loaded: ${m.error}. Downloading it again under Settings → Voice may help.`);
  });
  w.on("error", (e: Error) => lost(`The speech model stopped: ${e.message}`));
  w.on("exit", () => lost("The speech model stopped."));
  w.unref();
  w.postMessage({ type: "load" });
  return (thread = w);
}

/** Keeps the thread loaded while something is said (the idle timer starts again afterwards, idleSoon). */
export const stayAwake = () => clearTimeout(idleTimer);

/** A piece of text (sayable already) said by a Supertonic voice, in its turn on the thread's line. */
export function superSay(
  text: string,
  lang: string,
  voice: string,
  speed: number,
): Promise<{ pcm: Float32Array; rate: number; ms: number }> {
  return new Promise((done, fail) => {
    const id = ++runs;
    asked.set(id, { done, fail });
    model().postMessage({ type: "run", id, text, lang, voice, speed });
  });
}
