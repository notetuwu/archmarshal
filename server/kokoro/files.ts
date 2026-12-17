// Kokoro's files: where each comes from (a fixed revision), the voices offered, whether all are here, and the download.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";
import { save } from "../voice";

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
