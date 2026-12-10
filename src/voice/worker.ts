// Speech to text, on this computer: Whisper run by transformers.js in a worker of its own (a part of the page that is
// only fetched when the microphone is first used). The model's files come from Hugging Face the first time and are
// kept by the browser; the sound itself never leaves the page. On a browser with WebGPU the graphics card does the
// work, else the processor (WebAssembly).
import { env, pipeline } from "@huggingface/transformers";
// The runtime's own files, served by the app itself instead of fetched from a CDN.
import ortMjs from "../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs?url";
import ortWasm from "../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm?url";

/** The model: a multilingual Whisper, small enough to answer in a few seconds without a graphics card. */
export const MODEL = "onnx-community/whisper-base";
/** The languages it chooses between by listening (Whisper's names for them). */
const LANGUAGES: [code: string, name: string][] = [["en", "english"], ["de", "german"]];

export type ToWorker = { type: "load" } | { type: "run"; id: number; audio: Float32Array };
export type FromWorker =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready"; device: string }
  | { type: "text"; id: number; text: string; language: string; ms: number }
  | { type: "error"; id?: number; error: string };

const say = (m: FromWorker) => (self as unknown as Worker).postMessage(m);
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: unknown } };
if (onnx.wasm) onnx.wasm.wasmPaths = { mjs: new URL(ortMjs, self.location.href).href, wasm: new URL(ortWasm, self.location.href).href };
env.allowLocalModels = false;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let asr: any = null, loading: Promise<void> | null = null, device = "wasm";
/** Gets the model (the first time: from the internet, saying how far it is), and makes it ready. */
function load() {
  return (loading ||= (async () => {
    const sizes = new Map<string, [loaded: number, total: number]>();
    const progress_callback = (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
      if (p.status !== "progress" || !p.file || !p.total) return;
      sizes.set(p.file, [p.loaded || 0, p.total]);
      let loaded = 0, total = 0;
      for (const [l, t] of sizes.values()) { loaded += l; total += t; }
      say({ type: "progress", loaded, total });
    };
    const make = (dev: "webgpu" | "wasm") => pipeline("automatic-speech-recognition", MODEL, {
      device: dev, dtype: dev === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8", progress_callback,
    } as Parameters<typeof pipeline>[2]);
    const gpu = !!(navigator as unknown as { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu && !!(await (navigator as unknown as { gpu: { requestAdapter: () => Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
    if (gpu) try { asr = await make("webgpu"); device = "webgpu"; } catch { asr = null; }
    if (!asr) { asr = await make("wasm"); device = "wasm"; }
    say({ type: "ready", device });
  })().catch((e) => { loading = null; throw e; }));
}

/** Which of the languages is spoken: Whisper's own guess after hearing the start (its first word after "start of
 *  transcript" is the language), taken among the ones above. English when it can't be told. */
async function languageOf(audio: Float32Array): Promise<string> {
  try {
    const { Tensor } = await import("@huggingface/transformers");
    const tok = asr.tokenizer, id = (t: string): number => Number(tok.convert_tokens_to_ids ? tok.convert_tokens_to_ids([t])[0] : tok.model.convert_tokens_to_ids([t])[0]);
    const inputs = await asr.processor(audio.subarray(0, 16000 * 30));
    const out = await asr.model({ input_features: inputs.input_features, decoder_input_ids: new Tensor("int64", BigInt64Array.from([BigInt(id("<|startoftranscript|>"))]), [1, 1]) });
    const logits = out.logits.data as Float32Array, vocab = out.logits.dims[out.logits.dims.length - 1], from = logits.length - vocab;
    let best = LANGUAGES[0][1], most = -Infinity;
    for (const [code, name] of LANGUAGES) { const v = logits[from + id(`<|${code}|>`)]; if (v > most) { most = v; best = name; } }
    return best;
  } catch { return LANGUAGES[0][1]; }
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const m = e.data;
  try {
    await load();
    if (m.type !== "run") return;
    const at = performance.now();
    const language = await languageOf(m.audio);
    // (Longer than Whisper's 30 seconds: in pieces that overlap, put together again.)
    const r = await asr(m.audio, { language, task: "transcribe", chunk_length_s: 30, stride_length_s: 5 });
    say({ type: "text", id: m.id, text: String((Array.isArray(r) ? r[0]?.text : r?.text) || "").trim(), language, ms: Math.round(performance.now() - at) });
  } catch (err) { say({ type: "error", ...(m.type === "run" ? { id: m.id } : {}), error: (err as Error)?.message || String(err) }); }
};
