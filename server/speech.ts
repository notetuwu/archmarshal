// Reading aloud: text turned into speech on this computer, the mirror of voice input (voice.ts).
//
// The voice is Supertone's Supertonic 3 (the ONNX export Supertone published, 31 languages with English and German
// among them, ten preset voices that each speak all of them), run with onnxruntime-node on the processor's cores, in a
// thread of its own that stays loaded between sentences. It needs no dictionary of pronunciations: the model reads the
// letters themselves. Its files are a download (Settings → Voice, kept in data/voice/supertonic-3/), and so is the
// engine it runs on, the same one voice input uses: nothing of it comes with the app, and once it's here nothing is
// sent anywhere.
//
//   GET    /api/voice/speech                 → {installed, voice, rate, auto, size, …the download under way}
//   PUT    /api/voice/speech                 {voice?, rate?, auto?}   what's picked (kept in data/voice/speech.json)
//   POST   /api/voice/supertonic             downloads it (and the engine, when it isn't here)
//   DELETE /api/voice/supertonic             stops its download, or removes it (and the engine, when nothing else uses it)
//   GET    /api/voice/voices                 → [{id, name, language, installed}]
//   POST   /api/voice/speak                  {text, voice?, rate?} → audio/wav (16-bit, one channel, 44.1 kHz) of that text:
//                                            a sentence or a few; asked while another is made, it waits its turn
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { DATA } from "./store";
import { engineHere, engineUnused, engineUsers, ENGINE_SIZE, fetchEngine, fetchingEngine, lib, save } from "./voice";

/** Supertone/supertonic-3 at the revision that was tried here (its files' sizes say a download is whole). */
const REPO_URL = "https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/";
const DIR = path.join(DATA, "voice", "supertonic-3");
const VOICE_IDS = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"] as const;
const STYLE_SIZES = [292046, 292423, 290794, 291808, 291479, 291748, 292055, 290198, 291522, 291469];
const FILES: [string, number][] = [
  ["onnx/tts.json", 8253], ["onnx/unicode_indexer.json", 277676], ["onnx/duration_predictor.onnx", 3700147],
  ["onnx/text_encoder.onnx", 36416150], ["onnx/vocoder.onnx", 101424195], ["onnx/vector_estimator.onnx", 256534781],
  ...VOICE_IDS.map((v, i): [string, number] => [`voice_styles/${v}.json`, STYLE_SIZES[i]]),
];
const SIZE = FILES.reduce((a, [, n]) => a + n, 0);
/** Four of the processor's cores, as voice input: a sentence of six seconds takes about half a second here. */
const THREADS = 4;
/** The model makes its sound in this many steps: eight is its makers' choice (five is a third quicker, a little rougher). */
const STEPS = 8;
/** The thread is let go after this long without anything to say (it holds about a gigabyte). */
const IDLE_MS = 10 * 60_000;
/** The most text one request may carry. */
const MOST_CHARS = 4000;

export type SpeechVoice = typeof VOICE_IDS[number];
const isVoice = (v: unknown): v is SpeechVoice => typeof v === "string" && (VOICE_IDS as readonly string[]).includes(v);
/** The voices: Supertonic names them only by a letter and a number, so they're called that, with what they are. */
const VOICES = VOICE_IDS.map((id) => ({ id, name: `${id[0] === "F" ? "Female" : "Male"} voice ${id[1]}`, language: "multilingual" }));

const here = () => FILES.every(([f, n]) => { try { return fs.statSync(path.join(DIR, f)).size === n; } catch { return false; } });
const ready = () => engineHere() && here();

// ---- What's picked: the voice, how fast, whether answers are read by themselves --------------------------------------

const PREFS = path.join(DATA, "voice", "speech.json");
interface Prefs { voice: SpeechVoice; rate: number; auto: boolean }
function prefs(): Prefs {
  let p: Partial<Prefs> = {};
  try { p = JSON.parse(fs.readFileSync(PREFS, "utf8")); } catch { /* none yet */ }
  return { voice: isVoice(p.voice) ? p.voice : "F1", rate: clampRate(p.rate), auto: p.auto === true };
}
function clampRate(r: unknown): number { const n = Number(r); return Number.isFinite(n) && n > 0 ? Math.min(2, Math.max(0.5, n)) : 1; }

// ---- The download -------------------------------------------------------------------------------------------------------

let download: { stage: "engine" | "model"; received: number; total: number; error?: string; stop?: AbortController } | null = null;

async function fetchSpeech() {
  const stop = new AbortController();
  const d: NonNullable<typeof download> = { stage: "engine", received: 0, total: 0, stop };
  download = d;
  try {
    if (!engineHere()) await fetchEngine(d, stop.signal);
    Object.assign(d, { stage: "model", received: 0, total: SIZE });
    for (const [f, size] of FILES) {
      const file = path.join(DIR, f);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (fs.existsSync(file) && fs.statSync(file).size === size) { d.received += size; continue; }
      const res = await fetch(REPO_URL + f, { redirect: "follow", signal: stop.signal });
      if (!res.ok || !res.body) throw new Error(`huggingface.co answered HTTP ${res.status} for ${f}.`);
      const part = `${file}.part`;
      await save(res, part, (n) => { d.received += n; });
      if (fs.statSync(part).size !== size) throw new Error(`${f} came incomplete. Try again.`);
      fs.renameSync(part, file);
    }
    download = null;
  } catch (e) {
    const why = stop.signal.aborted ? "" : (e as Error).name === "TypeError" ? `${d.stage === "engine" ? "github.com" : "huggingface.co"} couldn't be reached. Are you online?` : (e as Error).message;
    if (download === d) download = why ? { ...d, stop: undefined, error: why } : null;
  }
}

function remove() {
  if (download && !download.error) download.stop?.abort();
  download = null;
  letGo();
  fs.rmSync(DIR, { recursive: true, force: true });
  engineUnused();
}

const state = () => {
  const p = prefs();
  return {
    installed: here(), ready: ready(), size: SIZE, ...p,
    voiceEngine: { installed: engineHere(), size: ENGINE_SIZE },
    ...(download ? { download: { stage: download.stage, received: download.received, total: download.total, ...(download.error ? { error: download.error } : {}) } } : {}),
  };
};

// ---- The model, in its own thread -------------------------------------------------------------------------------------

/** What the thread runs (plain JavaScript, so it starts the same under tsx and when built). Told `run` with a piece of
 *  text, its language, voice and speed, it says the sound (float samples at 44.1 kHz). The text is prepared as
 *  Supertone's own example prepares it (its helper.js, MIT), then goes through four models: how long each letter
 *  lasts, the text's meaning, the sound's shape made out of noise in STEPS steps, and the sound itself. */
const THREAD = `
const { parentPort, workerData } = require("node:worker_threads");
const fs = require("node:fs"), path = require("node:path");
let ort, dp, te, ve, vo, cfg, indexer, loading = null;
const styles = new Map();
const at = (f) => path.join(workerData.dir, f);
function load() {
  return (loading ||= (async () => {
    const m = await import(workerData.ort);
    ort = m.default || m;
    const opt = { executionProviders: ["cpu"], intraOpNumThreads: workerData.threads, extra: { session: { intra_op: { allow_spinning: "0" } } } };
    [dp, te, ve, vo] = await Promise.all(["duration_predictor", "text_encoder", "vector_estimator", "vocoder"].map((n) => ort.InferenceSession.create(at("onnx/" + n + ".onnx"), opt)));
    cfg = JSON.parse(fs.readFileSync(at("onnx/tts.json"), "utf8"));
    indexer = JSON.parse(fs.readFileSync(at("onnx/unicode_indexer.json"), "utf8"));
    // (The first run is slow: done now, on a word, so the first sentence isn't.)
    await run({ text: "Hi.", lang: "en", voice: "F1", speed: 1 });
  })().catch((e) => { loading = null; throw e; }));
}
function style(id) {
  if (!styles.has(id)) {
    const j = JSON.parse(fs.readFileSync(at("voice_styles/" + id + ".json"), "utf8"));
    styles.set(id, { ttl: new ort.Tensor("float32", Float32Array.from(j.style_ttl.data.flat(Infinity)), j.style_ttl.dims), dp: new ort.Tensor("float32", Float32Array.from(j.style_dp.data.flat(Infinity)), j.style_dp.dims) });
  }
  return styles.get(id);
}
const SWAP = [["\\u2013", "-"], ["\\u2011", "-"], ["\\u2014", "-"], ["_", " "], ["\\u201C", '"'], ["\\u201D", '"'], ["\\u2018", "'"], ["\\u2019", "'"], ["\\u00B4", "'"], ["\`", "'"], ["[", " "], ["]", " "], ["|", " "], ["/", " "], ["#", " "], ["\\u2192", " "], ["\\u2190", " "], ["@", " at "], ["e.g.,", "for example, "], ["i.e.,", "that is, "]];
function prepare(text, lang) {
  text = text.normalize("NFKD").replace(/\\p{Extended_Pictographic}/gu, "");
  for (const [a, b] of SWAP) text = text.split(a).join(b);
  text = text.replace(/[\\u2665\\u2606\\u2661\\u00A9\\\\]/g, "").replace(/ ([,.!?;:'])/g, "$1").replace(/"{2,}/g, '"').replace(/'{2,}/g, "'").replace(/\\s+/g, " ").trim();
  if (!/[.!?;:,'"')\\]}\\u2026\\u3002\\u300D\\u300F\\u3011\\u3009\\u300B\\u203A\\u00BB]$/.test(text)) text += ".";
  return "<" + lang + ">" + text + "</" + lang + ">";
}
function randn() { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); }
async function run(m) {
  const ids = [];
  for (const c of prepare(m.text, m.lang)) { const i = indexer[c.charCodeAt(0)]; if (i >= 0) ids.push(BigInt(i)); }
  const L = ids.length, st = style(m.voice);
  const idsT = new ort.Tensor("int64", BigInt64Array.from(ids), [1, L]), mask = new ort.Tensor("float32", new Float32Array(L).fill(1), [1, 1, L]);
  const d = await dp.run({ text_ids: idsT, style_dp: st.dp, text_mask: mask });
  const dur = d.duration.data[0] / m.speed;
  const e = await te.run({ text_ids: idsT, style_ttl: st.ttl, text_mask: mask });
  const SR = cfg.ae.sample_rate, chunk = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor, D = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
  const T = Math.max(1, Math.ceil((dur * SR) / chunk));
  let x = new Float32Array(D * T);
  for (let i = 0; i < x.length; i++) x[i] = randn();
  const lmask = new ort.Tensor("float32", new Float32Array(T).fill(1), [1, 1, T]), total = new ort.Tensor("float32", Float32Array.from([workerData.steps]), [1]);
  for (let k = 0; k < workerData.steps; k++) {
    const r = await ve.run({ noisy_latent: new ort.Tensor("float32", x, [1, D, T]), text_emb: e.text_emb, style_ttl: st.ttl, text_mask: mask, latent_mask: lmask, total_step: total, current_step: new ort.Tensor("float32", Float32Array.from([k]), [1]) });
    x = Float32Array.from(r.denoised_latent.data);
  }
  const w = await vo.run({ latent: new ort.Tensor("float32", x, [1, D, T]) });
  return { pcm: Float32Array.from(w.wav_tts.data.subarray(0, Math.floor(dur * SR))), rate: SR };
}
let line = Promise.resolve();
parentPort.on("message", (m) => {
  if (m.type === "load") { load().then(() => parentPort.postMessage({ type: "ready" }), (e) => parentPort.postMessage({ type: "error", error: String(e && e.message || e) })); return; }
  line = line.then(async () => {
    try {
      await load();
      const t = Date.now(), r = await run(m);
      parentPort.postMessage({ type: "audio", id: m.id, pcm: r.pcm, rate: r.rate, ms: Date.now() - t }, [r.pcm.buffer]);
    } catch (e) { parentPort.postMessage({ type: "error", id: m.id, error: String(e && e.message || e) }); }
  });
});
`;

let thread: Worker | null = null, runs = 0, idleTimer: NodeJS.Timeout | undefined;
const asked = new Map<number, { done: (r: { pcm: Float32Array; rate: number; ms: number }) => void; fail: (e: Error) => void }>();

function letGo() {
  if (!thread) return;
  const w = thread;
  thread = null;
  void w.terminate();
  for (const a of asked.values()) a.fail(new Error("The speech model was let go (its files were removed or replaced)."));
  asked.clear();
}
function idleSoon() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!asked.size) letGo(); }, IDLE_MS);
  idleTimer.unref();
}

function model(): Worker {
  if (thread) return thread;
  const w = new Worker(THREAD, { eval: true, workerData: { ort: lib("ort"), dir: DIR, threads: THREADS, steps: STEPS } });
  const lost = (why: string) => {
    if (thread !== w) return;
    thread = null;
    for (const a of asked.values()) a.fail(new Error(why));
    asked.clear();
  };
  w.on("message", (m: any) => {
    if (m.type === "audio") { asked.get(m.id)?.done(m); asked.delete(m.id); }
    else if (m.type === "error" && m.id !== undefined) { asked.get(m.id)?.fail(new Error(m.error)); asked.delete(m.id); }
    else if (m.type === "error") lost(`The speech model couldn't be loaded: ${m.error}. Downloading it again under Settings → Voice may help.`);
  });
  w.on("error", (e: Error) => lost(`The speech model stopped: ${e.message}`));
  w.on("exit", () => lost("The speech model stopped."));
  w.unref();
  w.postMessage({ type: "load" });
  return (thread = w);
}

engineUsers.push({ here, letGo, fetchingEngine: () => download?.stage === "engine" && !download.error });

/** Which language a piece of text is in, for the model: German when it looks German, else English. */
const GERMAN = /\b(und|der|die|das|ist|nicht|ich|ein|eine|mit|auf|für|den|dem|sich|auch|es|zu|von|wir|sie|du|wie|kann|wird|sind|oder|aber|noch|nur|schon|hier|wenn|dass|bitte|danke)\b/gi;
const ENGLISH = /\b(the|and|is|are|not|you|with|for|this|that|of|to|it|was|be|have|can|will|or|but|on|in|what|your)\b/gi;
export function languageOf(text: string): "en" | "de" {
  const de = (text.match(GERMAN) || []).length + (/[äöüßÄÖÜ]/.test(text) ? 2 : 0), en = (text.match(ENGLISH) || []).length;
  return de > en ? "de" : "en";
}

/** Pieces the model takes well: whole sentences, at most about 300 letters each. */
function pieces(text: string): string[] {
  const out: string[] = [];
  let held = "";
  // (Each sentence alone, so each is said in its own language; as the page splits them, src/voice/speak.ts.)
  for (const s of text.split(/(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|z\.B|bzw|ca|Nr|Abs|usw)\.)(?<=[.!?…]["')\]]*)\s+(?=[^a-zäöü])|\n+/)) {
    // (A short one, "Hello!", goes with the next: alone it's said with a long silence after it.)
    let rest = (held ? `${held} ${s}` : s).trim();
    held = "";
    if (rest.length < 24) { held = rest; continue; }
    while (rest.length > 300) { const cut = Math.max(rest.lastIndexOf(", ", 300), rest.lastIndexOf(" ", 300), 150); out.push(rest.slice(0, cut + 1).trim()); rest = rest.slice(cut + 1).trim(); }
    if (rest) out.push(rest);
  }
  if (held) out.push(held);
  return out;
}

/** The text as sound: each piece in turn (the thread has a line, so requests wait their turn), with a short pause
 *  between them. */
async function synthesize(text: string, voice: SpeechVoice, rate: number, gone: () => boolean): Promise<{ pcm: Float32Array; rate: number; ms: number }> {
  clearTimeout(idleTimer);
  const all: Float32Array[] = [];
  let sr = 44100, ms = 0;
  try {
    for (const p of pieces(text)) {
      // (The page stopped listening: the rest isn't made.)
      if (gone()) break;
      const r = await new Promise<{ pcm: Float32Array; rate: number; ms: number }>((done, fail) => {
        const id = ++runs;
        asked.set(id, { done, fail });
        // (Speed: Supertonic's own pace is 1.05; the person's rate goes on top of it.)
        model().postMessage({ type: "run", id, text: p, lang: languageOf(p), voice, speed: 1.05 * rate });
      });
      if (all.length) all.push(new Float32Array(Math.round(r.rate * 0.25)));
      all.push(trim(r.pcm, r.rate)); sr = r.rate; ms += r.ms;
    }
  } finally { idleSoon(); }
  // (A pause at the end, as between two sentences: the page plays one answer's sentences one after the other.)
  all.push(new Float32Array(Math.round(sr * 0.2)));
  const pcm = new Float32Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const a of all) { pcm.set(a, at); at += a.length; }
  return { pcm, rate: sr, ms };
}

/** The silence the model leaves before and after what it says, cut to a twentieth of a second. */
function trim(pcm: Float32Array, rate: number): Float32Array {
  const W = Math.round(rate / 100), loud = (at: number) => { let e = 0; for (let i = at; i < Math.min(pcm.length, at + W); i++) e += pcm[i] * pcm[i]; return Math.sqrt(e / W) > 0.006; };
  let from = 0, to = pcm.length;
  while (from < pcm.length && !loud(from)) from += W;
  while (to > from && !loud(Math.max(0, to - W))) to -= W;
  const keep = Math.round(rate * 0.05);
  return from >= to ? pcm.subarray(0, 0) : pcm.subarray(Math.max(0, from - keep), Math.min(pcm.length, to + keep));
}

/** 16-bit WAV, one channel. */
function wav(pcm: Float32Array, rate: number): Buffer {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write("RIFF", 0); b.writeUInt32LE(36 + pcm.length * 2, 4); b.write("WAVE", 8); b.write("fmt ", 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), 44 + i * 2);
  return b;
}

function readBody(req: http.IncomingMessage, most: number): Promise<any> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => { size += c.length; if (size > most) { reject(new Error("Too much at once")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")); } catch { resolve({}); } });
    req.on("error", reject);
  });
}

const NOT_SET_UP = "Reading aloud needs a download first: Settings → Voice → Reading aloud.";

/** /api/voice/speech, /supertonic, /voices and /speak. False: not one of them. */
export async function handleSpeech(method: string, p: string, req: http.IncomingMessage, res: http.ServerResponse): Promise<boolean> {
  const json = (status: number, b: unknown) => { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(b)); };
  const what = p.slice("/api/voice/".length);
  if (what === "speech") {
    if (method === "GET") { json(200, state()); return true; }
    if (method === "PUT") {
      const b = await readBody(req, 2000), now = prefs();
      const next: Prefs = { voice: isVoice(b.voice) ? b.voice : now.voice, rate: b.rate === undefined ? now.rate : clampRate(b.rate), auto: typeof b.auto === "boolean" ? b.auto : now.auto };
      fs.mkdirSync(path.dirname(PREFS), { recursive: true });
      fs.writeFileSync(PREFS, JSON.stringify(next));
      json(200, state());
      return true;
    }
  }
  if (what === "supertonic") {
    req.resume();
    if (method === "POST") {
      if (fetchingEngine() && !(download && !download.error)) { json(409, { error: "Voice input's download is fetching the voice engine: wait for it, then try again." }); return true; }
      if (!download || download.error) void fetchSpeech();
      json(200, state());
      return true;
    }
    if (method === "DELETE") {
      // (A download under way is stopped, and what's whole of it stays for next time; a finished one is removed.)
      if (download && !download.error) { download.stop?.abort(); download = null; }
      else remove();
      json(200, state());
      return true;
    }
  }
  if (what === "voices" && method === "GET") {
    const installed = ready();
    json(200, VOICES.map((v) => ({ ...v, installed })));
    return true;
  }
  if (what === "speak" && method === "POST") {
    let b: any;
    try { b = await readBody(req, MOST_CHARS * 4 + 1000); } catch { json(413, { error: `At most ${MOST_CHARS} characters at once.` }); return true; }
    const text = String(b.text || "").trim();
    if (!ready()) { json(409, { error: NOT_SET_UP, setUp: true }); return true; }
    if (!text) { json(400, { error: "Nothing to say." }); return true; }
    if (text.length > MOST_CHARS) { json(413, { error: `At most ${MOST_CHARS} characters at once.` }); return true; }
    const p = prefs();
    let gone = false;
    res.on("close", () => { gone = true; });
    try {
      const r = await synthesize(text, isVoice(b.voice) ? b.voice : p.voice, b.rate === undefined ? p.rate : clampRate(b.rate), () => gone);
      // (The page may have stopped listening meanwhile: then there's no one to send it to.)
      if (gone) return true;
      res.writeHead(200, { "Content-Type": "audio/wav", "Cache-Control": "no-store", "X-Speech-Ms": String(r.ms) }).end(wav(r.pcm, r.rate));
    } catch (e) { if (!gone) json(500, { error: (e as Error).message }); }
    return true;
  }
  return false;
}
