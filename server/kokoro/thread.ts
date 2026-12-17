// Kokoro's model in its own thread: onnxruntime-node on four cores, loaded once, asked one piece at a time.
import path from "node:path";
import { Worker } from "node:worker_threads";
import { lib } from "../voice";
import { KOKORO_DIR } from "./files";
import { forgetWords, kokoroTokens, styleOf } from "./tokens";

/** Told `run` with tokens, a style and a speed, it says the sound (float samples at 24 kHz). */
const THREAD = `
const { parentPort, workerData } = require("node:worker_threads");
let ort, session, loading = null;
function load() {
  return (loading ||= (async () => {
    const m = await import(workerData.ort);
    ort = m.default || m;
    session = await ort.InferenceSession.create(workerData.model, { executionProviders: ["cpu"], intraOpNumThreads: workerData.threads, extra: { session: { intra_op: { allow_spinning: "0" } } } });
    // (The first run is slow: done now, so the first sentence isn't.)
    await run({ ids: [50, 83, 54, 31], style: new Float32Array(256), speed: 1 });
  })().catch((e) => { loading = null; throw e; }));
}
async function run(m) {
  const ids = [0, ...m.ids, 0];
  const r = await session.run({ input_ids: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, ids.length]), style: new ort.Tensor("float32", m.style, [1, 256]), speed: new ort.Tensor("float32", Float32Array.from([m.speed]), [1]) });
  return Float32Array.from(r.waveform.data);
}
let line = Promise.resolve();
parentPort.on("message", (m) => {
  if (m.type === "load") { load().then(() => parentPort.postMessage({ type: "ready" }), (e) => parentPort.postMessage({ type: "error", error: String(e && e.message || e) })); return; }
  line = line.then(async () => {
    try {
      await load();
      const t = Date.now(), pcm = await run(m);
      parentPort.postMessage({ type: "audio", id: m.id, pcm, rate: 24000, ms: Date.now() - t }, [pcm.buffer]);
    } catch (e) { parentPort.postMessage({ type: "error", id: m.id, error: String(e && e.message || e) }); }
  });
});
`;

let thread: Worker | null = null,
  runs = 0;
const asked = new Map<
  number,
  { done: (r: { pcm: Float32Array; rate: number; ms: number }) => void; fail: (e: Error) => void }
>();

/** The thread and the dictionaries are let go (idle for long, or the files go). */
export function letGoKokoro() {
  forgetWords();
  if (!thread) return;
  const w = thread;
  thread = null;
  void w.terminate();
  for (const a of asked.values())
    a.fail(new Error("The speech model was let go (its files were removed or replaced)."));
  asked.clear();
}
export const kokoroBusy = () => asked.size > 0;

function model(): Worker {
  if (thread) return thread;
  const w = new Worker(THREAD, {
    eval: true,
    workerData: { ort: lib("ort"), model: path.join(KOKORO_DIR, "model.onnx"), threads: 4 },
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
      lost(`Kokoro couldn't be loaded: ${m.error}. Downloading it again under Settings → Voice may help.`);
  });
  w.on("error", (e: Error) => lost(`Kokoro stopped: ${e.message}`));
  w.on("exit", () => lost("Kokoro stopped."));
  w.unref();
  w.postMessage({ type: "load" });
  return (thread = w);
}

/** A piece of text (sayable already) said by a Kokoro voice; `speed` 1 is its own pace. */
export function kokoroSay(
  text: string,
  voice: string,
  speed: number,
): Promise<{ pcm: Float32Array; rate: number; ms: number }> {
  const { ids } = kokoroTokens(text, voice);
  if (!ids.length) return Promise.resolve({ pcm: new Float32Array(0), rate: 24000, ms: 0 });
  const style = styleOf(voice, ids.length);
  return new Promise((done, fail) => {
    const id = ++runs;
    asked.set(id, { done, fail });
    model().postMessage({ type: "run", id, ids, style, speed });
  });
}
