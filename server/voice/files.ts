// What voice input is made of on disk: the engine, each model's files and sizes, which one is chosen, and its limits.
import fs from "node:fs";
import path from "node:path";
import { PACKAGED, VERSION } from "../desktop";
import { REPO } from "../update";
import { DATA } from "../store";

/** Whisper "base": the best of its sizes that keeps up with someone speaking on a processor alone (measured here: ten
 *  seconds of sound in 0.4 s; "small" writes better German but takes 1 s). */
export const VOICE_MODEL = "onnx-community/whisper-base";
export const RATE = 16000;
/** How many of the processor's cores it may use: four are nearly as quick as eight here (0.45 s against 0.41 s for ten
 *  seconds of sound) at half the work, and sixteen are slower. */
export const THREADS = 4;
/** A recording ends by itself after this long, and is forgotten when no sound came for this long. */
export const MOST_SECONDS = 600;
export const QUIET_MS = 30_000;
/** The model's thread is let go after this long without a recording (it holds a few hundred MB). */
export const IDLE_MS = 10 * 60_000;

// ---- What's downloaded: the engine, and each model ------------------------------------------------------------------
//
// Nothing of voice input comes with the app. Settings → Voice input downloads a model (Whisper or Parakeet, from
// huggingface.co), and with the first one the engine both run on: onnxruntime-node, and transformers.js for Whisper,
// built for each system with every release (scripts/package.mjs, an asset "…-voice.zip" or ".tar.gz" of the release of
// this very version). An update keeps the engine unless it was built from other versions of those. A copy run from its
// folder has the engine in its node_modules.

declare const __VOICE_ENGINE__: string | undefined, __VOICE_ENGINE_SIZE__: number | undefined;
export type VoiceEngine = "whisper" | "parakeet" | "ultra";
export const ENGINES: VoiceEngine[] = ["ultra", "parakeet", "whisper"];
export const isEngine = (v: unknown): v is VoiceEngine => ENGINES.includes(v as VoiceEngine);
/** Parakeet, either of them (the same thread, and as quick). */
export const isParakeet = (m: VoiceEngine) => m !== "whisper";
export const NAMES: Record<VoiceEngine, string> = { whisper: "Whisper", parakeet: "Parakeet", ultra: "Parakeet Ultra" };
export const VOICE = path.join(DATA, "voice");
export const ENGINE_DIR = path.join(VOICE, "engine");
/** Which engine this version was built with ("transformers-…-ort-…"), and how big its download is. */
export const ENGINE_ID = typeof __VOICE_ENGINE__ === "string" ? __VOICE_ENGINE__ : "";
export const ENGINE_SIZE = typeof __VOICE_ENGINE_SIZE__ === "number" ? __VOICE_ENGINE_SIZE__ : 0;
export const WIN = process.platform === "win32";
/** The engine's asset in this version's release (ARCHMARSHAL_VOICE_URL: from elsewhere, to try it). */
export const engineUrl = () => {
  const plat = { win32: "windows", darwin: "macos", linux: "linux" }[process.platform as string] || process.platform,
    arch = process.arch === "arm64" ? "arm64" : "x64";
  return (
    process.env.ARCHMARSHAL_VOICE_URL ||
    `https://github.com/${REPO}/releases/download/v${VERSION}/Archmarshal-${VERSION}-${plat}-${arch}-voice.${WIN ? "zip" : "tar.gz"}`
  );
};
export const readJson = (file: string): any => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};
export const engineHere = () =>
  !PACKAGED || (!!ENGINE_ID && readJson(path.join(ENGINE_DIR, "engine.json"))?.id === ENGINE_ID);
/** Others that run on the engine (reading aloud, speak.ts): the engine stays while one of them has its files, their
 *  threads are let go before it's replaced, and only one fetches it at a time. */
export const engineUsers: { here: () => boolean; letGo: () => void; fetchingEngine: () => boolean }[] = [];

/** A model's files and their sizes (the size shows before the download, and says a file is whole). */
export interface Model {
  dir: string;
  url: string;
  files: [string, number][];
}
export const MODELS_DIR = path.join(VOICE, "models");
export const MODELS: Record<VoiceEngine, Model> = {
  whisper: {
    dir: path.join(MODELS_DIR, ...VOICE_MODEL.split("/")),
    url: `https://huggingface.co/${VOICE_MODEL}/resolve/main/`,
    files: [
      ["config.json", 2243],
      ["generation_config.json", 3832],
      ["preprocessor_config.json", 339],
      ["tokenizer.json", 2480466],
      ["tokenizer_config.json", 282682],
      ["onnx/encoder_model.onnx", 82468078],
      ["onnx/decoder_model_merged.onnx", 208521528],
    ],
  },
  parakeet: {
    dir: path.join(VOICE, "parakeet"),
    url: "https://huggingface.co/istupakov/parakeet-tdt-0.6b-v3-onnx/resolve/main/",
    files: [
      ["nemo128.onnx", 139764],
      ["vocab.txt", 93939],
      ["decoder_joint-model.int8.onnx", 18202004],
      ["encoder-model.int8.onnx", 652183999],
    ],
  },
  // (At the revision that was measured here: its files' sizes say a download is whole.)
  ultra: {
    dir: path.join(VOICE, "parakeet-ultra"),
    url: "https://huggingface.co/Olicorne/parakeet-tdt-0.6b-v3-ultra-onnx/resolve/a5d45d5a3e5808d88530630d9a8f0582fa1654b9/",
    files: [
      ["nemo128.onnx", 139764],
      ["vocab.txt", 93939],
      ["int8/decoder_joint-model.int8.onnx", 18203490],
      ["int8/encoder-model.int8.onnx", 649431593],
    ],
  },
};
export const sizeOf = (m: VoiceEngine) => MODELS[m].files.reduce((a, [, n]) => a + n, 0);
export const here = (m: VoiceEngine) =>
  MODELS[m].files.every(([f, n]) => {
    try {
      return fs.statSync(path.join(MODELS[m].dir, f)).size === n;
    } catch {
      return false;
    }
  });
const ENGINE_FILE = path.join(VOICE, "engine.json");
export const chosen = (): VoiceEngine => {
  const e = readJson(ENGINE_FILE)?.engine;
  return isEngine(e) ? e : "whisper";
};
export const choose = (m: VoiceEngine) => {
  fs.mkdirSync(VOICE, { recursive: true });
  fs.writeFileSync(ENGINE_FILE, JSON.stringify({ engine: m }));
};
/** The model used: the one chosen when it's here, else the best other one that is; null: voice input isn't set up. */
export const engine = (): VoiceEngine | null => {
  if (!engineHere()) return null;
  const c = chosen();
  return here(c) ? c : ENGINES.find(here) || null;
};
export const NOT_SET_UP = "Voice input needs a download first: pick a model under Settings → Voice.";
