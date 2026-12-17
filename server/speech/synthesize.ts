// A text made into one sound: piece by piece, each by the voice for its language, joined with short pauses.
import { languageOf, sayable, type Lang } from "../../shared/sayable";
import { isKokoroVoice, kokoroSay } from "../kokoro";
import { voiceFor } from "./prefs";
import { pieces, resample, trim } from "./sound";
import { idleSoon, stayAwake, superSay } from "./thread";

export const NOT_SET_UP = "Reading aloud needs a download first: Settings → Voice → Reading aloud.";

/** The text as sound: each piece in turn (the thread has a line, so requests wait their turn), with a short pause
 *  between them. */
export async function synthesize(
  text: string,
  voice: string | undefined,
  rate: number,
  gone: () => boolean,
  around?: Lang,
): Promise<{ pcm: Float32Array; rate: number; ms: number; voices: string[] }> {
  stayAwake();
  const made: { pcm: Float32Array; rate: number }[] = [],
    voices: string[] = [];
  let ms = 0;
  // (The language of the text around a piece: what the page says it is, else the whole text's. A piece that is mostly
  // a number and a currency has too few words of its own to tell.)
  const near = around || languageOf(text);
  try {
    for (const p of pieces(text)) {
      // (The page stopped listening: the rest isn't made.)
      if (gone()) break;
      const lang = languageOf(p, near),
        v = voiceFor(lang, voice);
      if (!v) throw new Error(NOT_SET_UP);
      // (Either engine reads words only: numbers, dates, money and units go to it as words, shared/sayable/.)
      const r = isKokoroVoice(v)
        ? await kokoroSay(sayable(p, lang), v, rate)
        : // (Speed: Supertonic's own pace is 1.05; the person's rate goes on top of it.)
          await superSay(sayable(p, lang), lang, v, 1.05 * rate);
      made.push({ pcm: trim(r.pcm, r.rate), rate: r.rate });
      ms += r.ms;
      if (!voices.includes(v)) voices.push(v);
    }
  } finally {
    idleSoon();
  }
  // (One rate for all: Kokoro's 24 kHz is brought to Supertonic's 44.1 kHz when a text has both.)
  const sr = made.length ? Math.max(...made.map((m) => m.rate)) : 44100;
  const all: Float32Array[] = [];
  for (const m of made) {
    if (all.length) all.push(new Float32Array(Math.round(sr * 0.25)));
    all.push(m.rate === sr ? m.pcm : resample(m.pcm, m.rate, sr));
  }
  // (A pause at the end, as between two sentences: the page plays one answer's sentences one after the other.)
  all.push(new Float32Array(Math.round(sr * 0.2)));
  const pcm = new Float32Array(all.reduce((a, b) => a + b.length, 0));
  let at = 0;
  for (const a of all) {
    pcm.set(a, at);
    at += a.length;
  }
  return { pcm, rate: sr, ms, voices };
}
