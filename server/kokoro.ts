// Reading aloud's second voice engine: Kokoro (hexgrad/Kokoro-82M v1.0, Apache-2.0), the more natural voice, English
// only, with British and American voices of its own. Run as Supertonic is (speech.ts): onnxruntime-node on four of the
// processor's cores, in a thread that stays loaded between sentences. Kokoro reads phonemes, not letters: each sentence
// is turned into them here first (phonemes.ts, Misaki's dictionaries and its small network).
//
// All of it is one download into data/voice/kokoro/, each file from a fixed revision: the model (the full-precision
// ONNX export of onnx-community, which keeps up six times faster than it speaks here; its 8-bit build was three times
// slower), the voices offered, Misaki's British and American dictionaries (github.com, hexgrad/misaki) and its
// networks for words they lack. Nothing is sent anywhere once it's here.
import fs from "node:fs";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { lexicon, loadGuess, phonemize, type Guess, type Lexicon } from "./phonemes";
import { DATA } from "./store";
import { lib, save } from "./voice";

const HF = "https://huggingface.co/";
const MODEL = `${HF}onnx-community/Kokoro-82M-v1.0-ONNX/resolve/1939ad2a8e416c0acfeecc08a694d14ef25f2231/`;
const MISAKI = "https://raw.githubusercontent.com/hexgrad/misaki/fba1236595f2d2bf21d414ba6e57d25256afada3/misaki/data/";
const NET = {
  gb: `${HF}PeterReid/graphemes_to_phonemes_en_gb/resolve/d8357d5067fa26a5c34134d6bbcf4bbf000c0ac8/`,
  us: `${HF}PeterReid/graphemes_to_phonemes_en_us/resolve/a5631b285d18d59483c32c0c3379cb9fac924f4b/`,
};
export const KOKORO_DIR = path.join(DATA, "voice", "kokoro");

export type Accent = "British" | "American";
/** The voices offered: Kokoro's British ones, and its American ones its makers grade C+ or better (the others were
 *  trained on minutes of speech and sound it). Named as Kokoro names them. */
export const KOKORO_VOICES: { id: string; name: string; accent: Accent; gender: "male" | "female" }[] = [
  ["bm_george", "George"],
  ["bm_fable", "Fable"],
  ["bm_lewis", "Lewis"],
  ["bm_daniel", "Daniel"],
  ["bf_emma", "Emma"],
  ["bf_isabella", "Isabella"],
  ["bf_alice", "Alice"],
  ["bf_lily", "Lily"],
  ["af_heart", "Heart"],
  ["af_bella", "Bella"],
  ["af_nicole", "Nicole"],
  ["af_aoede", "Aoede"],
  ["af_kore", "Kore"],
  ["af_sarah", "Sarah"],
  ["am_michael", "Michael"],
  ["am_fenrir", "Fenrir"],
  ["am_puck", "Puck"],
].map(([id, name]) => ({
  id,
  name,
  accent: id[0] === "b" ? "British" : "American",
  gender: id[1] === "m" ? "male" : "female",
}));
export const isKokoroVoice = (v: unknown): v is string =>
  typeof v === "string" && KOKORO_VOICES.some((x) => x.id === v);
/** The calm British man: English's voice once Kokoro is here, unless another was picked. */
export const KOKORO_DEFAULT = "bm_george";

/** [where from, where to in KOKORO_DIR, its size] */
const FILES: [string, string, number][] = [
  [`${MODEL}onnx/model.onnx`, "model.onnx", 325532232],
  [`${MODEL}tokenizer.json`, "tokenizer.json", 3497],
  ...KOKORO_VOICES.map((v): [string, string, number] => [`${MODEL}voices/${v.id}.bin`, `voices/${v.id}.bin`, 522240]),
  [`${MISAKI}gb_gold.json`, "misaki/gb_gold.json", 2838552],
  [`${MISAKI}gb_silver.json`, "misaki/gb_silver.json", 3663898],
  [`${MISAKI}us_gold.json`, "misaki/us_gold.json", 3000469],
  [`${MISAKI}us_silver.json`, "misaki/us_silver.json", 3099517],
  [`${NET.gb}model.safetensors`, "guess/gb.safetensors", 3011692],
  [`${NET.gb}config.json`, "guess/gb.json", 1246],
  [`${NET.us}model.safetensors`, "guess/us.safetensors", 3011692],
  [`${NET.us}config.json`, "guess/us.json", 1257],
];
export const KOKORO_SIZE = FILES.reduce((a, [, , n]) => a + n, 0);
export const kokoroHere = () =>
  FILES.every(([, f, n]) => {
    try {
      return fs.statSync(path.join(KOKORO_DIR, f)).size === n;
    } catch {
      return false;
    }
  });

/** Its files, one after the other (those already whole are kept). */
export async function fetchKokoro(d: { stage: string; received: number; total: number }, signal: AbortSignal) {
  Object.assign(d, { stage: "model", received: 0, total: KOKORO_SIZE });
  for (const [url, f, size] of FILES) {
    const file = path.join(KOKORO_DIR, f);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size === size) {
      d.received += size;
      continue;
    }
    const res = await fetch(url, { redirect: "follow", signal });
    if (!res.ok || !res.body)
      throw new Error(`${new URL(url).host} answered HTTP ${res.status} for ${path.basename(f)}.`);
    const part = `${file}.part`;
    await save(res, part, (n) => {
      d.received += n;
    });
    if (fs.statSync(part).size !== size) throw new Error(`${path.basename(f)} came incomplete. Try again.`);
    fs.renameSync(part, file);
  }
}

export function removeKokoro() {
  letGoKokoro();
  fs.rmSync(KOKORO_DIR, { recursive: true, force: true });
}

// ---- Words into phonemes (here, in the server's own thread: a dictionary lookup, a millisecond a sentence) -------------

const said: Partial<Record<"gb" | "us", { lex: Lexicon; guess: Guess }>> = {};
let vocab: Record<string, number> | null = null;
const styles = new Map<string, Float32Array>();
function phonemesOf(accent: "gb" | "us") {
  return (said[accent] ||= {
    lex: lexicon(readJson(`misaki/${accent}_gold.json`), readJson(`misaki/${accent}_silver.json`), accent === "gb"),
    guess: loadGuess(
      fs.readFileSync(path.join(KOKORO_DIR, `guess/${accent}.safetensors`)),
      readJson(`guess/${accent}.json`),
    ),
  });
}
const readJson = (f: string) => JSON.parse(fs.readFileSync(path.join(KOKORO_DIR, f), "utf8"));

/** A voice's style for a text of `n` phonemes (each voice has one for every length, up to 510). */
function styleOf(voice: string, n: number): Float32Array {
  let pack = styles.get(voice);
  if (!pack) {
    const b = fs.readFileSync(path.join(KOKORO_DIR, `voices/${voice}.bin`));
    pack = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    styles.set(voice, pack);
  }
  const at = Math.max(0, Math.min(n, pack.length / 256) - 1);
  return pack.slice(at * 256, at * 256 + 256);
}

/** Text that's sayable already (no digits) as Kokoro's tokens, in the voice's accent: at most 510 of them. */
export function kokoroTokens(text: string, voice: string): { ps: string; ids: number[] } {
  vocab ||= readJson("tokenizer.json").model.vocab as Record<string, number>;
  const p = phonemesOf(voice[0] === "b" ? "gb" : "us");
  const ps = phonemize(text, p.lex, p.guess);
  return {
    ps,
    ids: [...ps]
      .map((c) => vocab![c])
      .filter((x) => x !== undefined)
      .slice(0, 510),
  };
}

// ---- The model, in its own thread -------------------------------------------------------------------------------------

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
  delete said.gb;
  delete said.us;
  vocab = null;
  styles.clear();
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
