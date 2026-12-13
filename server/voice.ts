// Voice input: what the person says into the microphone, turned into text on this computer, while they speak.
//
// The page sends the sound as it records it (16 kHz, one channel), and gets back the text so far, again and again. The
// text is Whisper's (the "base" model, which knows English and German among others, run by transformers.js) or
// Parakeet's, on the processor's cores, in a thread of its own so the server goes on answering. Both are downloads
// (Settings → Voice input, kept in data/voice/), and so is the engine they run on: nothing of it comes with the app.
// The sound itself never leaves the computer.
//
// So that a long dictation stays quick and what's shown doesn't change under the reader, the text *settles* as it
// goes: the recording is cut at the speaker's pauses (found by loudness), a stretch that ended with a pause is
// transcribed once as a whole and then left alone, and only the stretch still being spoken (the "tail", a few seconds)
// is worked out again on every pass. When the person stops, only that tail is gone over once more.
//
//   GET    /api/voice                 → {model, ready, loading?: 0..1, available, …what's downloaded}
//   PUT    /api/voice/engine          {engine}                 which model is used (one that's downloaded)
//   POST   /api/voice/whisper|parakeet                         downloads it (and the engine, when it isn't here)
//   DELETE /api/voice/whisper|parakeet                         stops its download, or removes it (the last one: the engine too)
//   GET    /api/voice/warm            → {ready}                the model is loaded now (the pointer is on the microphone)
//   POST   /api/voice/start           → {id, ready}            a recording begins (and the model is loaded)
//   POST   /api/voice/:id/audio       raw 16-bit samples, 16 kHz, one channel, little-endian; every quarter second or so
//   GET    /api/voice/:id/text        server-sent events: {text, settled} whenever it changes (text: all of it; settled:
//                                     the part that won't change), {loading: 0..1} while the model is fetched, {error}
//   POST   /api/voice/:id/stop        → {text, language}       the last words are gone over, and that's the text
//   DELETE /api/voice/:id             → {ok}                   thrown away
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { PACKAGED, VERSION } from "./desktop";
import { DATA } from "./store";
import { REPO } from "./update";

/** Whisper "base": the best of its sizes that keeps up with someone speaking on a processor alone (measured here: ten
 *  seconds of sound in 0.4 s; "small" writes better German but takes 1 s). */
export const VOICE_MODEL = "onnx-community/whisper-base";
const RATE = 16000;
/** How many of the processor's cores it may use: four are nearly as quick as eight here (0.45 s against 0.41 s for ten
 *  seconds of sound) at half the work, and sixteen are slower. */
const THREADS = 4;
/** A recording ends by itself after this long, and is forgotten when no sound came for this long. */
const MOST_SECONDS = 600, QUIET_MS = 30_000;
/** The model's thread is let go after this long without a recording (it holds a few hundred MB). */
const IDLE_MS = 10 * 60_000;

// ---- The model, in its own thread --------------------------------------------------------------------------------------

/** What the thread runs (plain JavaScript, so it starts the same under tsx and when built). It's told `load`, and
 *  `run` with samples; it says how far the download is, that it's ready, and the text of each run. Which of English
 *  and German is spoken is Whisper's own guess from the start of the sound (its first word after "start of
 *  transcript" is the language). */
const THREAD = `
const { parentPort, workerData } = require("node:worker_threads");
const LANGUAGES = [["en", "english"], ["de", "german"]];
let asr = null, loading = null, Tensor = null;
const sizes = new Map();
function load() {
  return (loading ||= (async () => {
    const lib = await import(workerData.lib);
    Tensor = lib.Tensor;
    // (Only the files Settings → Voice input downloaded: it never goes online by itself.)
    lib.env.allowRemoteModels = false;
    lib.env.allowLocalModels = true;
    lib.env.localModelPath = workerData.models;
    asr = await lib.pipeline("automatic-speech-recognition", workerData.model, {
      device: "cpu", dtype: "fp32", // (Its threads sleep between two pieces of work instead of spinning: else they keep cores busy doing nothing.)
      session_options: { intraOpNumThreads: workerData.threads, extra: { session: { intra_op: { allow_spinning: "0" } } } },
      progress_callback: (p) => {
        if (p.status !== "progress" || !p.file || !p.total) return;
        sizes.set(p.file, [p.loaded || 0, p.total]);
        let loaded = 0, total = 0;
        for (const [l, t] of sizes.values()) { loaded += l; total += t; }
        parentPort.postMessage({ type: "progress", loaded, total });
      },
    });
    // (The first run is slow: done here, on a moment of silence, so the person's first words aren't.)
    await asr(new Float32Array(16000), { language: "english", task: "transcribe", max_new_tokens: 4 }).catch(() => {});
    parentPort.postMessage({ type: "ready" });
  })().catch((e) => { loading = null; throw e; }));
}
async function languageOf(audio) {
  try {
    const tok = asr.tokenizer, id = (t) => Number(tok.convert_tokens_to_ids ? tok.convert_tokens_to_ids([t])[0] : tok.model.convert_tokens_to_ids([t])[0]);
    const inputs = await asr.processor(audio.subarray(0, 16000 * 30));
    const out = await asr.model({ input_features: inputs.input_features, decoder_input_ids: new Tensor("int64", BigInt64Array.from([BigInt(id("<|startoftranscript|>"))]), [1, 1]) });
    const logits = out.logits.data, vocab = out.logits.dims[out.logits.dims.length - 1], from = logits.length - vocab;
    let pick = LANGUAGES[0][1], most = -Infinity;
    for (const [code, name] of LANGUAGES) { const v = logits[from + id("<|" + code + "|>")]; if (v > most) { most = v; pick = name; } }
    return pick;
  } catch { return LANGUAGES[0][1]; }
}
let line = Promise.resolve();
parentPort.on("message", (m) => {
  if (m.type === "load") { load().catch((e) => parentPort.postMessage({ type: "error", error: String(e && e.message || e) })); return; }
  line = line.then(async () => {
    try {
      await load();
      const at = Date.now(), audio = m.audio;
      const language = m.language || await languageOf(audio);
      // (No more words than fit into the time: a short or quiet piece can set the model stammering on and on.)
      const r = await asr(audio, { language, task: "transcribe", max_new_tokens: Math.ceil((audio.length / 16000) * 7) + 16, no_repeat_ngram_size: 4 });
      const text = String((Array.isArray(r) ? r[0] && r[0].text : r && r.text) || "").trim();
      parentPort.postMessage({ type: "text", id: m.id, text, language, ms: Date.now() - at });
    } catch (e) { parentPort.postMessage({ type: "error", id: m.id, error: String(e && e.message || e) }); }
  });
});
`;

/** Parakeet's thread: NVIDIA's Parakeet TDT 0.6B v3 (English, German and 23 more languages, with punctuation), in the
 *  ONNX export of onnx-asr (istupakov/parakeet-tdt-0.6b-v3-onnx, int8), run with onnxruntime-node, which comes with
 *  transformers.js anyway. Its files are an optional download (Settings → Voice input, see PARAKEET below). The sound
 *  goes through three models: nemo128 turns it into 128 mel bands, the encoder into one vector per 80 ms, and the
 *  decoder-joint, step by step, into the next token and how many of those steps it covers (that's TDT: it skips ahead
 *  instead of looking at every step). Same messages as Whisper's thread; it says no language (it needs none). */
const PARAKEET_THREAD = `
const { parentPort, workerData } = require("node:worker_threads");
const fs = require("node:fs"), path = require("node:path");
let ort, pre, enc, dec, loading = null, vocab = [], blank = 0, states = null, int = null;
const MAX_PER_STEP = 10;
function load() {
  return (loading ||= (async () => {
    const m = await import(workerData.ort);
    ort = m.default || m;
    const opt = { executionProviders: ["cpu"], intraOpNumThreads: workerData.threads, extra: { session: { intra_op: { allow_spinning: "0" } } } };
    const at = (f) => path.join(workerData.dir, f);
    pre = await ort.InferenceSession.create(at("nemo128.onnx"), opt);
    enc = await ort.InferenceSession.create(at("encoder-model.int8.onnx"), opt);
    dec = await ort.InferenceSession.create(at("decoder_joint-model.int8.onnx"), opt);
    for (const line of fs.readFileSync(at("vocab.txt"), "utf8").split(/\\r?\\n/)) {
      const i = line.lastIndexOf(" ");
      if (i <= 0) continue;
      const tok = line.slice(0, i).replace(/\\u2581/g, " "), id = Number(line.slice(i + 1));
      vocab[id] = tok;
      if (tok === "<blk>") blank = id;
    }
    // The decoder's memory (two LSTM states) and the integer type of its token input, from what it says it takes.
    const meta = Object.fromEntries((dec.inputMetadata || []).map((x) => [x.name, x]));
    const dims = (name, fallback) => (meta[name] && meta[name].shape || fallback).map((d, k) => (k === 1 ? 1 : typeof d === "number" ? d : fallback[k]));
    states = [dims("input_states_1", [2, 1, 640]), dims("input_states_2", [2, 1, 640])];
    int = meta.targets && /int64/.test(String(meta.targets.type)) ? "int64" : "int32";
    await run(new Float32Array(16000)).catch(() => {});
    parentPort.postMessage({ type: "ready" });
  })().catch((e) => { loading = null; throw e; }));
}
async function run(audio) {
  const n = audio.length;
  const p = await pre.run({ waveforms: new ort.Tensor("float32", audio, [1, n]), waveforms_lens: new ort.Tensor("int64", BigInt64Array.from([BigInt(n)]), [1]) });
  const e = await enc.run({ audio_signal: p.features, length: p.features_lens });
  const out = e.outputs, D = out.dims[1], T = out.dims[2], data = out.data;
  const len = Math.min(T, Number(e.encoded_lengths.data[0]));
  let s1 = new ort.Tensor("float32", new Float32Array(states[0].reduce((a, b) => a * b, 1)), states[0]);
  let s2 = new ort.Tensor("float32", new Float32Array(states[1].reduce((a, b) => a * b, 1)), states[1]);
  const tokens = [], V = vocab.length;
  const target = (id) => (int === "int64" ? new ort.Tensor("int64", BigInt64Array.from([BigInt(id)]), [1, 1]) : new ort.Tensor("int32", Int32Array.from([id]), [1, 1]));
  const one = int === "int64" ? new ort.Tensor("int64", BigInt64Array.from([1n]), [1]) : new ort.Tensor("int32", Int32Array.from([1]), [1]);
  let t = 0, emitted = 0;
  while (t < len) {
    const frame = new Float32Array(D);
    for (let d = 0; d < D; d++) frame[d] = data[d * T + t];
    const r = await dec.run({ encoder_outputs: new ort.Tensor("float32", frame, [1, D, 1]), targets: target(tokens.length ? tokens[tokens.length - 1] : blank), target_length: one, input_states_1: s1, input_states_2: s2 });
    const o = r.outputs.data;
    let token = 0, best = -Infinity;
    for (let i = 0; i < V; i++) if (o[i] > best) { best = o[i]; token = i; }
    let step = 0; best = -Infinity;
    for (let i = V; i < o.length; i++) if (o[i] > best) { best = o[i]; step = i - V; }
    if (token !== blank) { s1 = r.output_states_1; s2 = r.output_states_2; tokens.push(token); emitted++; }
    if (step > 0) { t += step; emitted = 0; }
    else if (token === blank || emitted >= MAX_PER_STEP) { t++; emitted = 0; }
  }
  return tokens.map((i) => vocab[i] || "").join("").replace(/<[^>]*>/g, "").trim();
}
let line = Promise.resolve();
parentPort.on("message", (m) => {
  if (m.type === "load") { load().catch((e) => parentPort.postMessage({ type: "error", error: String(e && e.message || e) })); return; }
  line = line.then(async () => {
    try {
      await load();
      const at = Date.now(), text = await run(m.audio);
      parentPort.postMessage({ type: "text", id: m.id, text, language: "", ms: Date.now() - at });
    } catch (e) { parentPort.postMessage({ type: "error", id: m.id, error: String(e && e.message || e) }); }
  });
});
`;

// ---- What's downloaded: the engine, and each model ------------------------------------------------------------------
//
// Nothing of voice input comes with the app. Settings → Voice input downloads a model (Whisper or Parakeet, from
// huggingface.co), and with the first one the engine both run on: onnxruntime-node, and transformers.js for Whisper,
// built for each system with every release (scripts/package.mjs, an asset "…-voice.zip" or ".tar.gz" of the release of
// this very version). An update keeps the engine unless it was built from other versions of those. A copy run from its
// folder has the engine in its node_modules.

declare const __VOICE_ENGINE__: string | undefined, __VOICE_ENGINE_SIZE__: number | undefined;
export type VoiceEngine = "whisper" | "parakeet";
const VOICE = path.join(DATA, "voice");
const ENGINE_DIR = path.join(VOICE, "engine");
/** Which engine this version was built with ("transformers-…-ort-…"), and how big its download is. */
const ENGINE_ID = typeof __VOICE_ENGINE__ === "string" ? __VOICE_ENGINE__ : "";
export const ENGINE_SIZE = typeof __VOICE_ENGINE_SIZE__ === "number" ? __VOICE_ENGINE_SIZE__ : 0;
const WIN = process.platform === "win32";
/** The engine's asset in this version's release (ARCHMARSHAL_VOICE_URL: from elsewhere, to try it). */
const engineUrl = () => {
  const plat = { win32: "windows", darwin: "macos", linux: "linux" }[process.platform as string] || process.platform, arch = process.arch === "arm64" ? "arm64" : "x64";
  return process.env.ARCHMARSHAL_VOICE_URL || `https://github.com/${REPO}/releases/download/v${VERSION}/Archmarshal-${VERSION}-${plat}-${arch}-voice.${WIN ? "zip" : "tar.gz"}`;
};
const readJson = (file: string): any => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
export const engineHere = () => !PACKAGED || (!!ENGINE_ID && readJson(path.join(ENGINE_DIR, "engine.json"))?.id === ENGINE_ID);
/** Others that run on the engine (reading aloud, speak.ts): the engine stays while one of them has its files, their
 *  threads are let go before it's replaced, and only one fetches it at a time. */
export const engineUsers: { here: () => boolean; letGo: () => void; fetchingEngine: () => boolean }[] = [];
export const fetchingEngine = () => (download?.stage === "engine" && !download.error) || engineUsers.some((u) => u.fetchingEngine());

/** A model's files and their sizes (the size shows before the download, and says a file is whole). */
interface Model { dir: string; url: string; files: [string, number][] }
const MODELS_DIR = path.join(VOICE, "models");
const MODELS: Record<VoiceEngine, Model> = {
  whisper: {
    dir: path.join(MODELS_DIR, ...VOICE_MODEL.split("/")), url: `https://huggingface.co/${VOICE_MODEL}/resolve/main/`,
    files: [["config.json", 2243], ["generation_config.json", 3832], ["preprocessor_config.json", 339], ["tokenizer.json", 2480466], ["tokenizer_config.json", 282682], ["onnx/encoder_model.onnx", 82468078], ["onnx/decoder_model_merged.onnx", 208521528]],
  },
  parakeet: {
    dir: path.join(VOICE, "parakeet"), url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/",
    files: [["nemo128.onnx", 139764], ["vocab.txt", 93939], ["decoder_joint-model.int8.onnx", 18202004], ["encoder-model.int8.onnx", 652183999]],
  },
};
const sizeOf = (m: VoiceEngine) => MODELS[m].files.reduce((a, [, n]) => a + n, 0);
const here = (m: VoiceEngine) => MODELS[m].files.every(([f, n]) => { try { return fs.statSync(path.join(MODELS[m].dir, f)).size === n; } catch { return false; } });
const ENGINE_FILE = path.join(VOICE, "engine.json");
const chosen = (): VoiceEngine => (readJson(ENGINE_FILE)?.engine === "parakeet" ? "parakeet" : "whisper");
const choose = (m: VoiceEngine) => { fs.mkdirSync(VOICE, { recursive: true }); fs.writeFileSync(ENGINE_FILE, JSON.stringify({ engine: m })); };
/** The model used: the one chosen when it's here, else the other one that is; null: voice input isn't set up. */
const engine = (): VoiceEngine | null => {
  if (!engineHere()) return null;
  const c = chosen(), other: VoiceEngine = c === "parakeet" ? "whisper" : "parakeet";
  return here(c) ? c : here(other) ? other : null;
};
const NOT_SET_UP = "Voice input needs a download first: pick Whisper or Parakeet under Settings → Voice.";

/** The download under way (one at a time): for which model, and whether it's at the engine or the model's files. */
let download: { model: VoiceEngine; stage: "engine" | "model"; received: number; total: number; error?: string; stop?: AbortController } | null = null;

/** Writes a response's body to a file, counting what came. */
export async function save(res: Response, file: string, count: (n: number) => void) {
  const out = fs.createWriteStream(file);
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
      count(chunk.length);
    }
  } finally { await new Promise((r) => out.end(r)); }
}

/** The engine: its archive, unpacked beside where it goes, then put in place of the one there was. */
export async function fetchEngine(d: { stage: string; received: number; total: number }, signal: AbortSignal) {
  Object.assign(d, { stage: "engine", received: 0, total: ENGINE_SIZE });
  const res = await fetch(engineUrl(), { redirect: "follow", signal });
  if (!res.ok || !res.body) throw new Error(res.status === 404 ? `This version's voice engine isn't on GitHub (${VERSION}).` : `GitHub answered HTTP ${res.status} for the voice engine.`);
  d.total = Number(res.headers.get("content-length")) || ENGINE_SIZE;
  const archive = path.join(VOICE, `engine-download.${WIN ? "zip" : "tar.gz"}`), fresh = path.join(VOICE, "engine-new");
  fs.mkdirSync(VOICE, { recursive: true });
  fs.rmSync(fresh, { recursive: true, force: true });
  try {
    await save(res, archive, (n) => { d.received += n; });
    if (d.total && fs.statSync(archive).size !== d.total) throw new Error("The voice engine came incomplete. Try again.");
    fs.mkdirSync(fresh);
    await new Promise<void>((resolve, reject) => {
      // (Windows' own tar reads zips.)
      const tar = WIN ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
      execFile(tar, [WIN ? "-xf" : "-xzf", archive, "-C", fresh], { windowsHide: true, timeout: 5 * 60e3 }, (e) => (e ? reject(new Error(`The voice engine couldn't be unpacked: ${e.message}`)) : resolve()));
    });
    const unpacked = path.join(fresh, "voice");
    if (readJson(path.join(unpacked, "engine.json"))?.id !== ENGINE_ID) throw new Error("The voice engine that came isn't the one this version needs.");
    letGo();
    for (const u of engineUsers) u.letGo();
    fs.rmSync(ENGINE_DIR, { recursive: true, force: true });
    fs.renameSync(unpacked, ENGINE_DIR);
  } finally {
    fs.rmSync(archive, { force: true });
    fs.rmSync(fresh, { recursive: true, force: true });
  }
}

/** A model's files, one after the other (those already whole are kept). */
async function fetchModel(m: VoiceEngine, d: NonNullable<typeof download>, signal: AbortSignal) {
  const { dir, url, files } = MODELS[m];
  Object.assign(d, { stage: "model", received: 0, total: sizeOf(m) });
  for (const [f, size] of files) {
    const file = path.join(dir, f);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size === size) { d.received += size; continue; }
    const res = await fetch(url + f, { redirect: "follow", signal });
    if (!res.ok || !res.body) throw new Error(`huggingface.co answered HTTP ${res.status} for ${f}.`);
    const part = `${file}.part`;
    await save(res, part, (n) => { d.received += n; });
    if (fs.statSync(part).size !== size) throw new Error(`${f} came incomplete. Try again.`);
    fs.renameSync(part, file);
  }
}

/** Download: the engine when it isn't here (yet, or for this version), then the model; it's used from then on. */
async function fetchVoice(m: VoiceEngine) {
  const stop = new AbortController();
  const d: NonNullable<typeof download> = { model: m, stage: "engine", received: 0, total: 0, stop };
  download = d;
  try {
    if (!engineHere()) await fetchEngine(d, stop.signal);
    if (!here(m)) await fetchModel(m, d, stop.signal);
    download = null;
    // (Chosen by downloading it: used from the next recording on.)
    choose(m);
    letGo();
  } catch (e) {
    const why = stop.signal.aborted ? "" : (e as Error).name === "TypeError" ? `${d.stage === "engine" ? "github.com" : "huggingface.co"} couldn't be reached. Are you online?` : (e as Error).message;
    if (download === d) download = why ? { ...d, stop: undefined, error: why } : null;
  }
}

/** Removes a model's files; with none left, the engine goes too (nothing of voice input stays). */
function remove(m: VoiceEngine) {
  if (download?.model === m) { download.stop?.abort(); download = null; }
  if (engine() === m || !engine()) letGo();
  if (!sessions.size || threadEngine !== m) fs.rmSync(MODELS[m].dir, { recursive: true, force: true });
  engineUnused();
}
/** With nothing that runs on it downloaded any more (no model of voice input's, nor reading aloud's), the engine goes too. */
export function engineUnused() {
  if (PACKAGED && !here("whisper") && !here("parakeet") && !sessions.size && !engineUsers.some((u) => u.here())) { letGo(); fs.rmSync(ENGINE_DIR, { recursive: true, force: true }); }
}

/** What Settings → Voice input shows. */
const engines = () => ({
  engine: engine(), chosen: chosen(), available: !!engine(),
  voiceEngine: { installed: engineHere(), size: ENGINE_SIZE, bundled: !PACKAGED },
  whisper: { installed: here("whisper"), size: sizeOf("whisper") },
  parakeet: { installed: here("parakeet"), size: sizeOf("parakeet") },
  ...(download ? { download: { model: download.model, stage: download.stage, received: download.received, total: download.total, ...(download.error ? { error: download.error } : {}) } } : {}),
});

/** The model's thread is let go (another engine was chosen, or its files go): the next recording starts the right one. */
function letGo() { if (thread && !sessions.size) { const w = thread; thread = null; ready = false; void w.terminate(); } }

let thread: Worker | null = null, threadEngine: VoiceEngine = "whisper", ready = false, loading: number | null = null, runs = 0, idleTimer: NodeJS.Timeout | undefined;
const asked = new Map<number, { done: (r: { text: string; language: string; ms: number }) => void; fail: (e: Error) => void }>();

/** Where the engine's two libraries are: the downloaded engine's (its small modules that hand them on), or this
 *  folder's node_modules for a copy run from its folder. */
export const lib = (name: "transformers" | "ort") => (PACKAGED
  ? pathToFileURL(path.join(ENGINE_DIR, `${name}.mjs`)).href
  : import.meta.resolve(name === "ort" ? "onnxruntime-node" : "@huggingface/transformers"));

/** The model's thread (started when it isn't there). Throws when voice input isn't set up. */
function model(): Worker {
  const use = engine();
  if (!use) throw new Error(NOT_SET_UP);
  if (thread && threadEngine === use) return thread;
  // (Another engine was chosen since: the old thread makes way.)
  if (thread) { const old = thread; thread = null; ready = false; void old.terminate(); }
  threadEngine = use;
  const w = use === "parakeet"
    ? new Worker(PARAKEET_THREAD, { eval: true, workerData: { ort: lib("ort"), dir: MODELS.parakeet.dir, threads: THREADS } })
    : new Worker(THREAD, { eval: true, workerData: { lib: lib("transformers"), models: `${MODELS_DIR}${path.sep}`, model: VOICE_MODEL, threads: THREADS } });
  const lost = (why: string) => {
    if (thread !== w) return;
    thread = null; ready = false; loading = null;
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
    }
    else if (m.type === "ready") { const fetched = loading !== null; ready = true; loading = null; for (const s of sessions.values()) { if (fetched) tell(s, { loading: 1 }); void pass(s); } }
    else if (m.type === "text") { asked.get(m.id)?.done(m); asked.delete(m.id); }
    else if (m.type === "error" && m.id !== undefined) { asked.get(m.id)?.fail(new Error(m.error)); asked.delete(m.id); }
    else if (m.type === "error") lost(`The speech model couldn't be loaded: ${m.error}. Downloading it again under Settings → Voice may help.`);
  });
  w.on("error", (e: Error) => lost(`The speech model stopped: ${e.message}`));
  w.on("exit", () => lost("The speech model stopped."));
  w.unref();
  w.postMessage({ type: "load" });
  return (thread = w);
}

/** Turns a piece of sound into text (one after the other: the thread has a line). */
function transcribe(audio: Float32Array, language?: string): Promise<{ text: string; language: string; ms: number }> {
  return new Promise((done, fail) => {
    const id = ++runs, copy = audio.slice();
    asked.set(id, { done, fail });
    model().postMessage({ type: "run", id, audio: copy, language }, [copy.buffer]);
  });
}

function idleSoon() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!sessions.size && thread) { const w = thread; thread = null; ready = false; void w.terminate(); } }, IDLE_MS);
  idleTimer.unref();
}

// ---- A recording -------------------------------------------------------------------------------------------------------

/** How loud each 20 ms of the sound is, for finding where the speaker pauses. */
const FRAME = RATE / 50;
/** A pause: this long without speech. A stretch is cut at one once that much more sound has come after it (so it's
 *  a pause and not the gap in "eight…y"), and never shorter than MIN_STRETCH. */
const PAUSE_FRAMES = 18, MIN_STRETCH = RATE * 1.2;
/** How often the tail is heard again: Parakeet is quick enough for four times a second, Whisper for two. */
const everyMs = () => (threadEngine === "parakeet" ? 250 : 450);
/** Someone who doesn't pause: past this long the tail is cut anyway, at its quietest place in the later part. */
const LONG_TAIL = RATE * 14;

interface Session {
  id: string; audio: Float32Array; length: number; loud: number[];
  /** The text that stays, where the tail begins (in samples), and the tail's text as last heard. */
  settled: string; from: number; tail: string; language?: string; languageAt: number;
  busy: boolean; began: number; again?: NodeJS.Timeout; stopping: boolean; ended: boolean; upTo: number; pages: Set<http.ServerResponse>; last: string; at: number; timer?: NodeJS.Timeout;
  /** Who waits for the pass that's under way to be through. */
  after: (() => void)[];
}
const sessions = new Map<string, Session>();

function tell(s: Session, m: object) { const line = `data: ${JSON.stringify(m)}\n\n`; for (const res of s.pages) { try { res.write(line); } catch { s.pages.delete(res); } } }
const join = (a: string, b: string) => (a && b ? `${a} ${b}` : a || b);
function say(s: Session) {
  const now = JSON.stringify([s.settled, s.tail]);
  if (now === s.last) return;
  s.last = now;
  tell(s, { text: join(s.settled, s.tail), settled: s.settled });
}

/** What counts as speech in this recording: well above its quietest moments (a microphone's own hiss), and above a
 *  least level. That least is low (-56 dBFS): a quiet microphone gives speech around -50 dBFS, and at 0.006, as it
 *  was, such speech was taken for silence and nothing was heard at all (measured: a sentence at -54 dBFS came back as
 *  "", at -48 dBFS half of it). */
function speechLevel(s: Session): number {
  const sorted = [...s.loud].sort((a, b) => a - b), floor = sorted[Math.floor(sorted.length * 0.1)] || 0, loud = sorted[Math.floor(sorted.length * 0.9)] || 0;
  // (A recording that is nearly all speech, as conversation mode's are, from the first word to the last: its quietest
  // tenth is speech too, and three and a half times that would be louder than the speech itself.)
  return Math.max(0.0015, Math.min(floor * 3.5, loud * 0.25));
}
/** Where the tail can be cut: the middle of the last pause in it that has had time to be one, as a sample index (0: nowhere yet). */
function cutAt(s: Session): number {
  const level = speechLevel(s), first = Math.ceil(s.from / FRAME), last = Math.floor(s.length / FRAME);
  let quiet = 0, best = 0;
  for (let f = first; f < last; f++) {
    if (s.loud[f] < level) { quiet++; continue; }
    // (Speech again after a pause: the pause before it is one to cut at, if there's enough before it.)
    if (quiet >= PAUSE_FRAMES) { const mid = (f - Math.floor(quiet / 2)) * FRAME; if (mid - s.from >= MIN_STRETCH) best = mid; }
    quiet = 0;
  }
  // (A pause that is still going on, long enough by now.)
  if (quiet >= PAUSE_FRAMES * 2) { const mid = (last - Math.floor(quiet / 2)) * FRAME; if (mid - s.from >= MIN_STRETCH) best = Math.max(best, mid); }
  if (best) return best;
  if (s.length - s.from < LONG_TAIL) return 0;
  // No pause in a long while: the quietest quarter second between 8 and 12 seconds in.
  let at = 0, least = Infinity;
  for (let f = first + 400; f < first + 600 && f + 12 < last; f++) { let sum = 0; for (let k = 0; k < 12; k++) sum += s.loud[f + k]; if (sum < least) { least = sum; at = (f + 6) * FRAME; } }
  return at;
}
/** Whether anything is said in a stretch (silence given to Whisper comes back as words it made up). */
function spoken(s: Session, from: number, to: number): boolean {
  const level = speechLevel(s);
  let n = 0;
  for (let f = Math.floor(from / FRAME); f < Math.floor(to / FRAME); f++) if (s.loud[f] >= level && ++n >= 6) return true;
  return false;
}
/** The part of a stretch that has speech in it, with a little room on each side. Parakeet gives nothing at all for a
 *  short phrase in a stretch that is mostly quiet ("I was thinking about, and" with a second of silence around it,
 *  measured: ""), which is what a pause in the middle of something said leaves on either side of a cut. */
function voiced(s: Session, from: number, to: number): [number, number] {
  const level = speechLevel(s), a = Math.floor(from / FRAME), b = Math.floor(to / FRAME);
  let first = -1, last = -1;
  for (let f = a; f < b; f++) if (s.loud[f] >= level) { if (first < 0) first = f; last = f; }
  if (first < 0) return [from, to];
  return [Math.max(from, (first - 15) * FRAME), Math.min(to, (last + 18) * FRAME)];
}
/** A pass that lost its way: the same few letters over and over. */
const lost = (text: string) => /(.{1,6}?)\1{5,}/.test(text);

/** One pass: a stretch that ended with a pause is settled, or else the tail is heard again. Then the next, while
 *  there's new sound. */
async function pass(s: Session): Promise<void> {
  if (s.busy || s.ended || !ready) return;
  // (Stopped: what's left is heard as one piece, pauses or not.)
  const cut = s.stopping ? 0 : cutAt(s), end = s.length;
  // (Nothing new since the last pass, and nothing to settle.)
  if (!cut && end - s.upTo < RATE * 0.3 && !s.stopping) return;
  if (!cut && end - s.from < RATE * 0.6 && !s.stopping) return;
  // (The tail is heard again twice a second at most: more would only keep the processor busy.)
  const wait = cut || s.stopping ? 0 : s.began + everyMs() - Date.now();
  if (wait > 0) { clearTimeout(s.again); s.again = setTimeout(() => void pass(s), wait); return; }
  s.busy = true; s.began = Date.now();
  const to = cut || end;
  try {
    let text = "";
    if (spoken(s, s.from, to)) {
      // Which language: heard once there's a second or two, and once more when there's more to go by.
      const sure = s.language && (s.languageAt >= RATE * 4 || to - s.from < RATE * 4);
      const [a, b] = voiced(s, Math.max(0, s.from - RATE * 0.1), to);
      const r = await transcribe(s.audio.subarray(a, b), sure ? s.language : undefined);
      if (!sure) { s.language = r.language; s.languageAt = to - s.from; }
      // (PORTAL_VOICE_LOG=1: how long each pass took, to compare the engines.)
      if (process.env.PORTAL_VOICE_LOG) console.log(`voice: ${threadEngine} heard ${((to - s.from) / RATE).toFixed(1)} s in ${r.ms} ms${cut ? " (settled)" : ""}: ${JSON.stringify(r.text)}`);
      text = lost(r.text) ? (cut ? "" : s.tail) : r.text;
    }
    if (s.ended) return;
    if (cut) { s.settled = join(s.settled, text); s.from = cut; s.tail = ""; s.upTo = Math.max(s.upTo, cut); }
    else { s.tail = text; s.upTo = end; }
    say(s);
  } catch (e) { tell(s, { error: (e as Error).message }); }
  finally {
    s.busy = false;
    for (const f of s.after.splice(0)) f();
  }
  if (!s.ended && !s.stopping) void pass(s);
}

function drop(s: Session) {
  s.ended = true;
  clearTimeout(s.timer); clearTimeout(s.again);
  sessions.delete(s.id);
  for (const res of s.pages) { try { res.end(); } catch { /* gone */ } }
  s.pages.clear();
  for (const f of s.after.splice(0)) f();
  idleSoon();
}

function readRaw(req: http.IncomingMessage, most: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size > most) { reject(new Error("Too much at once")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** /api/voice and below. False: not one of them. */
export async function handleVoice(method: string, p: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  const json = (status: number, b: unknown) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(b)); };
  const rest = p.slice("/api/voice".length).split("/").filter(Boolean);
  if (method === "GET" && !rest.length) { json(200, { model: VOICE_MODEL, ready, ...(loading !== null ? { loading } : {}), ...engines() }); return true; }
  // Settings → Voice input: which model, and each one's download (started, stopped, removed).
  if (rest[0] === "engine" && rest.length === 1 && method === "PUT") {
    const b = JSON.parse((await readRaw(req, 1000)).toString("utf8") || "{}");
    const m: VoiceEngine = b.engine === "parakeet" ? "parakeet" : "whisper";
    if (!here(m)) { json(400, { error: `Download ${m === "parakeet" ? "Parakeet" : "Whisper"} first.` }); return true; }
    choose(m);
    letGo();
    json(200, engines());
    return true;
  }
  if ((rest[0] === "whisper" || rest[0] === "parakeet") && rest.length === 1) {
    req.resume();
    const m: VoiceEngine = rest[0];
    if (method === "POST") {
      if ((download && !download.error && download.model !== m) || engineUsers.some((u) => u.fetchingEngine())) { json(409, { error: "Another download is under way: wait for it, or stop it." }); return true; }
      if (!download || download.error) void fetchVoice(m);
      json(200, engines());
      return true;
    }
    // (A download under way is stopped, and what's done of it stays for next time; a finished one is removed.)
    if (method === "DELETE") {
      if (download?.model === m && !download.error) { download.stop?.abort(); download = null; }
      else { if (download?.model === m) download = null; remove(m); }
      json(200, engines());
      return true;
    }
  }
  // (The pointer is on the microphone: the model is got ready, so the first words don't wait for it.)
  if (method === "GET" && rest.length === 1 && rest[0] === "warm") {
    if (!engine()) { json(200, { ready: false, available: false }); return true; }
    clearTimeout(idleTimer); model(); idleSoon(); json(200, { ready, available: true }); return true;
  }
  if (method === "POST" && rest.length === 1 && rest[0] === "start") {
    req.resume();
    if (!engine()) { json(409, { error: NOT_SET_UP, setUp: true }); return true; }
    // (One person, one microphone: a recording that was left behind makes way.)
    for (const old of [...sessions.values()]) if (Date.now() - old.at > 5000) drop(old);
    const s: Session = { id: crypto.randomBytes(12).toString("hex"), audio: new Float32Array(RATE * 60), length: 0, loud: [], settled: "", from: 0, tail: "", languageAt: 0, busy: false, began: 0, stopping: false, ended: false, upTo: 0, pages: new Set(), last: "", at: Date.now(), after: [] };
    sessions.set(s.id, s);
    clearTimeout(idleTimer);
    s.timer = setInterval(() => { if (Date.now() - s.at > QUIET_MS) drop(s); }, 5000);
    model();
    json(200, { id: s.id, ready });
    return true;
  }
  const s = sessions.get(rest[0] || "");
  if (!s || rest.length > 2) { if (rest.length) { req.resume(); json(404, { error: "That recording isn't there (any more)." }); return true; } return false; }
  if (method === "POST" && rest[1] === "audio") {
    const raw = await readRaw(req, RATE * 2 * 30);
    const n = Math.floor(raw.length / 2);
    if (s.length + n > RATE * MOST_SECONDS) { json(413, { error: "That's as long as a recording can be." }); return true; }
    if (s.length + n > s.audio.length) { const more = new Float32Array(Math.max(s.audio.length * 2, s.length + n)); more.set(s.audio.subarray(0, s.length)); s.audio = more; }
    for (let i = 0; i < n; i++) s.audio[s.length + i] = raw.readInt16LE(i * 2) / 32768;
    s.length += n; s.at = Date.now();
    // How loud each whole 20 ms of it is.
    for (let f = s.loud.length; (f + 1) * FRAME <= s.length; f++) { let sum = 0; for (let i = f * FRAME; i < (f + 1) * FRAME; i++) sum += s.audio[i] * s.audio[i]; s.loud.push(Math.sqrt(sum / FRAME)); }
    json(200, { ok: true });
    void pass(s);
    return true;
  }
  if (method === "GET" && rest[1] === "text") {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive", "X-Accel-Buffering": "no" });
    res.write(loading !== null ? `data: ${JSON.stringify({ loading })}\n\n` : ": listening\n\n");
    if (s.last) res.write(`data: ${JSON.stringify({ text: join(s.settled, s.tail), settled: s.settled })}\n\n`);
    s.pages.add(res);
    req.on("close", () => s.pages.delete(res));
    return true;
  }
  if (method === "POST" && rest[1] === "stop") {
    req.resume();
    s.stopping = true;
    // The pass under way is let finish; then what's left of the tail is heard once more, as a whole.
    if (s.busy) await new Promise<void>((done) => s.after.push(done));
    if (!s.ended && ready && s.length - s.from > RATE * 0.2 && s.upTo < s.length) await pass(s);
    else if (!s.ended && ready && s.length - s.from <= RATE * 0.2) s.tail = "";
    else if (!s.ended && !ready && s.length > RATE * 0.3) {
      // (Stopped before the model was there, the first time: waited for, since there's no text at all yet.)
      await new Promise<void>((done) => { const t = setInterval(() => { if (ready || s.ended || !thread) { clearInterval(t); done(); } }, 100); });
      // (Being ready set a pass going for every recording: that one is waited for, then what's left is heard.)
      if (s.busy) await new Promise<void>((done) => s.after.push(done));
      if (!s.ended && ready && s.upTo < s.length) await pass(s);
    }
    const text = join(s.settled, s.tail);
    drop(s);
    json(200, { text, language: s.language === "german" ? "de" : "en" });
    return true;
  }
  if (method === "DELETE" && rest.length === 1) { drop(s); json(200, { ok: true }); return true; }
  req.resume();
  return false;
}
