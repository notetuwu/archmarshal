// What's picked for reading aloud (the voices, how fast, whether answers are read by themselves), kept in
// data/voice/speech.json, and which voice says a sentence in a language.
import fs from "node:fs";
import path from "node:path";
import type { Lang } from "../../shared/sayable";
import { isKokoroVoice, KOKORO_DEFAULT } from "../kokoro";
import { DATA } from "../store";
import { isVoice, kokoroReady, superReady, type SpeechVoice } from "./voices";

const PREFS = path.join(DATA, "voice", "speech.json");
/** voice: English's (either engine's; it was the only one before there were two, and stays German's then too);
 *  voiceDe: German's, once picked; picked: English's voice was chosen by the person (before there was this mark: any
 *  but the first voice, F1, which was everyone's to start with). */
export interface Prefs {
  voice: string;
  voiceDe?: SpeechVoice;
  picked: boolean;
  rate: number;
  auto: boolean;
}
/** As last read or written (only Archmarshal writes the file): a sentence read aloud asks several times. */
let kept: Prefs | null = null;
export function prefs(): Prefs {
  kept ??= readPrefs();
  return { ...kept };
}
function readPrefs(): Prefs {
  let p: Partial<Prefs> = {};
  try {
    p = JSON.parse(fs.readFileSync(PREFS, "utf8"));
  } catch {
    /* none yet */
  }
  const voice = isVoice(p.voice) || isKokoroVoice(p.voice) ? p.voice : "F1";
  return {
    voice,
    ...(isVoice(p.voiceDe) ? { voiceDe: p.voiceDe } : {}),
    picked: typeof p.picked === "boolean" ? p.picked : voice !== "F1",
    rate: clampRate(p.rate),
    auto: p.auto === true,
  };
}
export function clampRate(r: unknown): number {
  const n = Number(r);
  return Number.isFinite(n) && n > 0 ? Math.min(2, Math.max(0.5, n)) : 1;
}
export function writePrefs(p: Prefs) {
  fs.mkdirSync(path.dirname(PREFS), { recursive: true });
  kept = null;
  fs.writeFileSync(PREFS, JSON.stringify(p));
}

/** The voice that says a sentence in `lang`: the one asked for when it speaks that language, else the one picked for
 *  it, else what's there (English: Kokoro's George, else Supertonic; German: Supertonic, else a Kokoro voice, which
 *  has no German and reads it as English would). Null: nothing is downloaded. */
export function voiceFor(lang: Lang, asked?: string): string | null {
  const s = superReady(),
    k = kokoroReady();
  const usable = (v: unknown): v is string => (isVoice(v) && s) || (isKokoroVoice(v) && k && lang === "en");
  if (usable(asked)) return asked;
  const p = prefs();
  if (lang === "en") return usable(p.voice) ? p.voice : k ? KOKORO_DEFAULT : s ? p.voiceDe || "F1" : null;
  const de = p.voiceDe || (isVoice(p.voice) ? p.voice : undefined);
  if (s) return de || (isKokoroVoice(p.voice) && p.voice[1] === "m" ? "M1" : "F1");
  return k ? (isKokoroVoice(p.voice) ? p.voice : KOKORO_DEFAULT) : null;
}
