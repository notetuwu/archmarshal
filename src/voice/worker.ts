// Speech to text, on this computer: Whisper run by transformers.js in a worker of its own (a part of the page that is
// only fetched when the microphone is first used). The models' files come from Hugging Face the first time and are
// kept by the browser; the sound itself never leaves the page. On a browser with WebGPU the graphics card does the
// work, else the processor (WebAssembly). There are two models: a tiny one that keeps up with someone speaking (the
// preview in the message box, "peek"), and a better one for the text that's kept ("run"). With WebGPU the better one
// is fast enough for both.
import { env, pipeline, Tensor } from "@huggingface/transformers";
// The runtime's own files, served by the app itself instead of fetched from a CDN.
import ortMjs from "../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url";
import ortWasm from "../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url";

/** The model for the text that's kept: a multilingual Whisper, small enough to answer in a few seconds without a
 *  graphics card. And the one for the preview while speaking. */
export const MODEL = "onnx-community/whisper-base";
export const LIVE_MODEL = "onnx-community/whisper-tiny";
/** The languages it chooses between by listening (Whisper's names for them). */
const LANGUAGES: [code: string, name: string][] = [["en", "english"], ["de", "german"]];

export type ToWorker = { type: "load" } | { type: "peek"; id: number; audio: Float32Array; language?: string } | { type: "run"; id: number; audio: Float32Array };
export type FromWorker =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready"; device: string }
  | { type: "peek"; id: number; text: string; language: string; ms: number }
  | { type: "text"; id: number; text: string; language: string; ms: number }
  | { type: "error"; id?: number; error: string };

const say = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown } };
if (onnx.wasm) onnx.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href };
env.allowLocalModels = false;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Asr = any;
let device: "webgpu" | "wasm" | "" = "";
const sizes = new Map<string, [loaded: number, total: number]>();
const progress_callback = (p: { status?: string; name?: string; file?: string; loaded?: number; total?: number }) => {
  if (p.status !== "progress" || !p.file || !p.total) return;
  sizes.set(`${p.name}/${p.file}`, [p.loaded || 0, p.total]);
  let loaded = 0, total = 0;
  for (const [l, t] of sizes.values()) { loaded += l; total += t; }
  say({ type: "progress", loaded, total });
};
const make = (model: string, dev: "webgpu" | "wasm"): Promise<Asr> => pipeline("automatic-speech-recognition", model, {
  device: dev, dtype: dev === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8", progress_callback,
} as Parameters<typeof pipeline>[2]);

let best: Promise<Asr> | null = null, live: Promise<Asr> | null = null;
/** The model for the text that's kept (the first time: from the internet, saying how far it is). */
function loadBest(): Promise<Asr> {
  return (best ||= (async () => {
    const nav = navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } };
    const gpu = !!nav.gpu && !!(await nav.gpu.requestAdapter().catch(() => null));
    let asr: Asr = null;
    if (gpu) try { asr = await make(MODEL, "webgpu"); device = "webgpu"; } catch { asr = null; }
    if (!asr) { asr = await make(MODEL, "wasm"); device = "wasm"; }
    return asr;
  })().catch((e) => { best = null; throw e; }));
}
/** The model for the preview: the tiny one, unless the graphics card makes the better one quick enough. */
function loadLive(): Promise<Asr> {
  return (live ||= (async () => {
    const nav = navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } };
    if (nav.gpu && (await nav.gpu.requestAdapter().catch(() => null))) { const asr = await loadBest(); if (device === "webgpu") return asr; }
    return make(LIVE_MODEL, "wasm");
  })().catch((e) => { live = null; throw e; }));
}
let told = false;
async function loadAll() { await Promise.all([loadLive(), loadBest()]); if (!told) { told = true; say({ type: "ready", device }); } }

/** Which of the languages is spoken: Whisper's own guess after hearing the start (its first word after "start of
 *  transcript" is the language), taken among the ones above. English when it can't be told. */
async function languageOf(asr: Asr, audio: Float32Array): Promise<string> {
  try {
    const tok = asr.tokenizer, id = (t: string): number => Number(tok.convert_tokens_to_ids ? tok.convert_tokens_to_ids([t])[0] : tok.model.convert_tokens_to_ids([t])[0]);
    const inputs = await asr.processor(audio.subarray(0, 16000 * 30));
    const out = await asr.model({ input_features: inputs.input_features, decoder_input_ids: new Tensor("int64", BigInt64Array.from([BigInt(id("<|startoftranscript|>"))]), [1, 1]) });
    const logits = out.logits.data as Float32Array, vocab = out.logits.dims[out.logits.dims.length - 1], from = logits.length - vocab;
    let pick = LANGUAGES[0][1], most = -Infinity;
    for (const [code, name] of LANGUAGES) { const v = logits[from + id(`<|${code}|>`)]; if (v > most) { most = v; pick = name; } }
    return pick;
  } catch { return LANGUAGES[0][1]; }
}
const textOf = (r: unknown) => String((Array.isArray(r) ? (r[0] as { text?: string })?.text : (r as { text?: string })?.text) || "").trim();

/** One thing at a time (the processor does one anyway): a peek waits for the peek before it. */
let line: Promise<unknown> = Promise.resolve();
self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  // (Getting the models doesn't wait in the line: the preview only needs the small one.)
  if (m.type === "load") { loadAll().catch((err) => say({ type: "error", error: (err as Error)?.message || String(err) })); return; }
  line = line.then(async () => {
    try {
      const at = performance.now();
      if (m.type === "peek") {
        const asr = await loadLive();
        const language = m.language || await languageOf(asr, m.audio);
        // (No more words than fit into the time: a short or quiet piece can set the small model stammering on and on.)
        const r = await asr(m.audio, { language, task: "transcribe", max_new_tokens: Math.ceil((m.audio.length / 16000) * 7) + 16, no_repeat_ngram_size: 4 });
        say({ type: "peek", id: m.id, text: textOf(r), language, ms: Math.round(performance.now() - at) });
        return;
      }
      const asr = await loadBest();
      const language = await languageOf(asr, m.audio);
      // (Longer than Whisper's 30 seconds: in pieces that overlap, put together again.)
      const r = await asr(m.audio, { language, task: "transcribe", chunk_length_s: 30, stride_length_s: 5 });
      say({ type: "text", id: m.id, text: textOf(r), language, ms: Math.round(performance.now() - at) });
    } catch (err) { say({ type: "error", id: m.id, error: (err as Error)?.message || String(err) }); }
  });
};
