// The scan: a sentence in pieces, each said by the first rule that matches there.
// ---- The scan -----------------------------------------------------------------------------------------------------
import type { Ctx } from "./context";
import type { Lang } from "./lang";
import { numberStyle } from "./parse";
import { RULES } from "./rules";

/** A piece of a sentence and what's said for it: the sentence's text from `from` to `to`, said as `say` (the text
 *  itself where no rule changed it). Together the pieces cover the sentence. */
export interface Said {
  from: number;
  to: number;
  say: string;
}

/** A sentence in pieces, each with what's said for it. */
export function spoken(text: string, lang: Lang): Said[] {
  const c: Ctx = { lang, style: numberStyle(text, lang), text };
  const out: Said[] = [];
  let plain = 0,
    i = 0;
  const flush = (to: number) => {
    if (to > plain) out.push({ from: plain, to, say: text.slice(plain, to) });
  };
  while (i < text.length) {
    let hit: { len: number; say: string } | null = null;
    // (A rule starts at a digit, a sign or a symbol, or where a word starts.)
    if (/[\d+\-−#€$£½¼¾⅓⅔⅛⅕⅒×÷=<>≤≥≠^*±~≈&\/–—.\s:QH]/.test(text[i]) || i === 0 || !/[\p{L}\d]/u.test(text[i - 1])) {
      for (const r of RULES) {
        r.re.lastIndex = i;
        const m = r.re.exec(text);
        if (!m || !m[0].length) continue;
        const say = r.say(m, c, i);
        if (say !== null) {
          hit = { len: m[0].length, say };
          break;
        }
      }
    }
    if (!hit) {
      i++;
      continue;
    }
    flush(i);
    // (Words don't run into the letters around them.)
    const prev = i > 0 ? text[i - 1] : " ",
      next = text[i + hit.len] || " ";
    let say = hit.say;
    if (/[\p{L}\d]/u.test(prev) && /^[\p{L}\d]/u.test(say)) say = ` ${say}`;
    if (/[\p{L}\d]/u.test(next) && /[\p{L}\d.]$/u.test(say)) say = `${say} `;
    // ("five p.m." at a sentence's end: one stop.)
    if (next === "." && say.endsWith(".")) say = say.slice(0, -1);
    out.push({ from: i, to: i + hit.len, say });
    i += hit.len;
    plain = i;
  }
  flush(text.length);
  return out;
}

/** A sentence as the words a person would say: numbers, dates, money and the rest written out (see the top). */
export function sayable(text: string, lang: Lang): string {
  return spoken(text, lang)
    .map((p) => p.say)
    .join("")
    .replace(/ {2,}/g, " ");
}

/** How many letters are said for a text (pacing: a written "1.964,55 €" lasts as long as its forty-odd letters). */
export function spokenLength(text: string, lang: Lang): number {
  return spoken(text, lang).reduce((n, p) => n + p.say.length, 0);
}
/** Where in a written text the voice is, once `n` of its said letters are said: in the piece being said, as far
 *  into its written text as into what's said for it. */
export function writtenAt(text: string, lang: Lang, n: number): number {
  for (const p of spoken(text, lang)) {
    if (n < p.say.length) return p.from + Math.floor((n / Math.max(1, p.say.length)) * (p.to - p.from));
    n -= p.say.length;
  }
  return text.length;
}
