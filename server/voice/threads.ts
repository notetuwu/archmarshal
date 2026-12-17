// The two programs the speech model runs in, each in a thread of its own: Whisper's (transformers.js) and Parakeet's
// (onnxruntime-node). Plain JavaScript in strings, so they start the same under tsx and when built.

/** What the thread runs (plain JavaScript, so it starts the same under tsx and when built). It's told `load`, and
 *  `run` with samples; it says how far the download is, that it's ready, and the text of each run. Which of English
 *  and German is spoken is Whisper's own guess from the start of the sound (its first word after "start of
 *  transcript" is the language). */
export const THREAD = `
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
 *  instead of looking at every step). Same messages as Whisper's thread; it says no language (it needs none).
 *  Parakeet Ultra (moondream/parakeet-ultra, the same model trained further, in Olicorne's ONNX export of the same
 *  layout) runs in the same thread, with its own two files. */
export const PARAKEET_THREAD = `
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
    enc = await ort.InferenceSession.create(at(workerData.encoder), opt);
    dec = await ort.InferenceSession.create(at(workerData.decoder), opt);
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
