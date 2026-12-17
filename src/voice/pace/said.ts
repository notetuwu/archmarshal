// How far the voice is: words shown one by one or not, how many letters the voice says for a text, where in the text it
// is after some of them, and how far into a line's sound it is (by the clock the sound plays to).
import { languageOf, spokenLength, writtenAt, type Lang } from "../../../shared/sayable";

/** Words appear one by one over a sentence's sound (false: the whole sentence as the voice starts it). Tried both: one
 *  by one reads as being said, the sound's length is known, and a whole sentence at once ran well ahead of a long one. */
export const WORD_BY_WORD = true;

/** How many letters the voice says for a text, and where in the text it is after `n` of them: the voice says
 *  "1.964,55 €" in forty-odd letters, so the words are drawn by what's said for them, not by how they're written. */
const saidCache = new Map<string, { lang: Lang; len: number }>();
export function saidLength(text: string): number {
  let c = saidCache.get(text);
  if (!c) {
    const lang = languageOf(text);
    c = { lang, len: spokenLength(text, lang) };
    if (saidCache.size > 200) saidCache.clear();
    saidCache.set(text, c);
  }
  return c.len;
}
export const writtenAfter = (text: string, n: number) => {
  saidLength(text);
  return writtenAt(text, saidCache.get(text)!.lang, n);
};

/** When a line's sound began and how long it lasts, by the clock it plays to (speak.ts). */
export interface Timing {
  start: number;
  dur: number;
  clock: () => number;
}

/** How far into a line's sound it is, 0 to 1. */
export const progress = (t: Timing) => (t.dur > 0 ? Math.min(1, Math.max(0, (t.clock() - t.start) / t.dur)) : 1);
