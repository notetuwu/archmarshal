// The program Supertonic's thread runs (plain JavaScript, kept as text so it starts the same under tsx and when built).

/** What the thread runs (plain JavaScript, so it starts the same under tsx and when built). Told `run` with a piece of
 *  text, its language, voice and speed, it says the sound (float samples at 44.1 kHz). The text is prepared as
 *  Supertone's own example prepares it (its helper.js, MIT), then goes through four models: how long each letter
 *  lasts, the text's meaning, the sound's shape made out of noise in STEPS steps, and the sound itself. */
export const THREAD = `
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
