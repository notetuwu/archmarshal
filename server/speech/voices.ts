// The voices of both engines and Supertonic's files: what's offered, what's downloaded, which engine can speak now.
import fs from "node:fs";
import path from "node:path";
import { isKokoroVoice, KOKORO_VOICES, kokoroHere } from "../kokoro";
import { DATA } from "../store";
import { engineHere } from "../voice";

/** Supertone/supertonic-3 at the revision that was tried here (its files' sizes say a download is whole). */
export const REPO_URL =
  "https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/";
export const DIR = path.join(DATA, "voice", "supertonic-3");
export const VOICE_IDS = ["F1", "F2", "F3", "F4", "F5", "M1", "M2", "M3", "M4", "M5"] as const;
export const STYLE_SIZES = [292046, 292423, 290794, 291808, 291479, 291748, 292055, 290198, 291522, 291469];
export const FILES: [string, number][] = [
  ["onnx/tts.json", 8253],
  ["onnx/unicode_indexer.json", 277676],
  ["onnx/duration_predictor.onnx", 3700147],
  ["onnx/text_encoder.onnx", 36416150],
  ["onnx/vocoder.onnx", 101424195],
  ["onnx/vector_estimator.onnx", 256534781],
  ...VOICE_IDS.map((v, i): [string, number] => [`voice_styles/${v}.json`, STYLE_SIZES[i]]),
];
export const SIZE = FILES.reduce((a, [, n]) => a + n, 0);
/** Four of the processor's cores, as voice input: a sentence of six seconds takes about half a second here. */
export const THREADS = 4;
/** The model makes its sound in this many steps: eight is its makers' choice (five is a third quicker, a little rougher). */
export const STEPS = 8;
/** The thread is let go after this long without anything to say (it holds about a gigabyte). */
export const IDLE_MS = 10 * 60_000;
/** The most text one request may carry. */
export const MOST_CHARS = 4000;

export type SpeechVoice = (typeof VOICE_IDS)[number];
export const isVoice = (v: unknown): v is SpeechVoice =>
  typeof v === "string" && (VOICE_IDS as readonly string[]).includes(v);
/** The voices: Supertonic names them only by a letter and a number, so they're called that, with what they are;
 *  Kokoro's by their own names, with their accent. */
export const VOICES = [
  ...VOICE_IDS.map((id) => ({
    id,
    name: `${id[0] === "F" ? "Female" : "Male"} voice ${id[1]}`,
    engine: "supertonic",
    languages: ["en", "de"],
    gender: id[0] === "F" ? "female" : "male",
  })),
  ...KOKORO_VOICES.map((v) => ({ ...v, engine: "kokoro", languages: ["en"] })),
];

export const here = () =>
  FILES.every(([f, n]) => {
    try {
      return fs.statSync(path.join(DIR, f)).size === n;
    } catch {
      return false;
    }
  });
/** Each engine, downloaded and runnable. */
export const superReady = () => engineHere() && here(),
  kokoroReady = () => engineHere() && kokoroHere();
export const ready = () => superReady() || kokoroReady();
