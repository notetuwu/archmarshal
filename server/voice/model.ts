// The speech model's thread: started for the model chosen, asked to turn sound into text, let go when idle.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { PACKAGED } from "../desktop";
import {
  VOICE_MODEL,
  THREADS,
  IDLE_MS,
  type VoiceEngine,
  isParakeet,
  ENGINE_DIR,
  MODELS_DIR,
  MODELS,
  engine,
  NOT_SET_UP,
} from "./files";
import { type Session, sessions, tell } from "./session";
import { THREAD, PARAKEET_THREAD } from "./threads";

/** The model's thread is let go (another engine was chosen, or its files go): the next recording starts the right one. */
export function letGo() {
  if (thread && !sessions.size) {
    const w = thread;
    thread = null;
    ready = false;
    void w.terminate();
  }
}

// (Read elsewhere, changed only here.)
export let thread: Worker | null = null;
export let threadEngine: VoiceEngine = "whisper";
export let ready = false;
export let loading: number | null = null;
export let idleTimer: NodeJS.Timeout | undefined;
let runs = 0;
const asked = new Map<
  number,
  { done: (r: { text: string; language: string; ms: number }) => void; fail: (e: Error) => void }
>();
/** What each recording gets once the model is ready: a pass (set by passes.ts, which needs this module, not the other way). */
let onReady: (s: Session) => void = () => {};
export const whenReady = (f: (s: Session) => void) => {
  onReady = f;
};

/** Where the engine's two libraries are: the downloaded engine's (its small modules that hand them on), or this
 *  folder's node_modules for a copy run from its folder. */
export const lib = (name: "transformers" | "ort") =>
  PACKAGED
    ? pathToFileURL(path.join(ENGINE_DIR, `${name}.mjs`)).href
    : import.meta.resolve(name === "ort" ? "onnxruntime-node" : "@huggingface/transformers");

/** The model's thread (started when it isn't there). Throws when voice input isn't set up. */
export function model(): Worker {
  const use = engine();
  if (!use) throw new Error(NOT_SET_UP);
  if (thread && threadEngine === use) return thread;
  // (Another engine was chosen since: the old thread makes way.)
  if (thread) {
    const old = thread;
    thread = null;
    ready = false;
    void old.terminate();
  }
  threadEngine = use;
  const w = isParakeet(use)
    ? new Worker(PARAKEET_THREAD, {
        eval: true,
        workerData: {
          ort: lib("ort"),
          dir: MODELS[use].dir,
          threads: THREADS,
          encoder: MODELS[use].files[3][0],
          decoder: MODELS[use].files[2][0],
        },
      })
    : new Worker(THREAD, {
        eval: true,
        workerData: {
          lib: lib("transformers"),
          models: `${MODELS_DIR}${path.sep}`,
          model: VOICE_MODEL,
          threads: THREADS,
        },
      });
  const lost = (why: string) => {
    if (thread !== w) return;
    thread = null;
    ready = false;
    loading = null;
    for (const a of asked.values()) a.fail(new Error(why));
    asked.clear();
    for (const s of sessions.values()) tell(s, { error: why });
  };
  w.on("message", (m: any) => {
    if (m.type === "progress") {
      // (Said per whole percent, and only while something is really being fetched: files that are here already "load" at once.)
      const now = m.total ? Math.floor((m.loaded / m.total) * 100) / 100 : 0;
      if (now >= 1 || now === loading) return;
      loading = now;
      for (const s of sessions.values()) tell(s, { loading });
    } else if (m.type === "ready") {
      const fetched = loading !== null;
      ready = true;
      loading = null;
      for (const s of sessions.values()) {
        if (fetched) tell(s, { loading: 1 });
        onReady(s);
      }
    } else if (m.type === "text") {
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

/** Turns a piece of sound into text (one after the other: the thread has a line). */
export function transcribe(
  audio: Float32Array,
  language?: string,
): Promise<{ text: string; language: string; ms: number }> {
  return new Promise((done, fail) => {
    const id = ++runs,
      copy = audio.slice();
    asked.set(id, { done, fail });
    model().postMessage({ type: "run", id, audio: copy, language }, [copy.buffer]);
  });
}

export function idleSoon() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (!sessions.size && thread) {
      const w = thread;
      thread = null;
      ready = false;
      void w.terminate();
    }
  }, IDLE_MS);
  idleTimer.unref();
}
