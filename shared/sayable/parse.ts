// Reading a written number ("1.964,55", "3.150", "8.8") by the sentence's style, and saying it.
// ---- Reading a written number ---------------------------------------------------------------------------------------
import type { Lang } from "./lang";
import { cardinal, digitByDigit } from "./numbers";

/** A number's whole part and decimals; `grouped`: written with thousands marks (so a long one is still a count). */
export interface Num {
  int: string;
  frac?: string;
  grouped?: boolean;
}
/** Which way the sentence writes its numbers: German ("1.964,55", "4,99"), English ("1,234.56", "8.8"), or neither. */
export function numberStyle(text: string, lang: Lang): Lang {
  let de = 0,
    en = 0;
  for (const [t] of text.matchAll(/(?<![\d.,])\d[\d.,]*\d(?![\d])/g)) {
    const dots = (t.match(/\./g) || []).length,
      commas = (t.match(/,/g) || []).length;
    if (dots && commas) {
      if (t.lastIndexOf(",") > t.lastIndexOf(".")) de++;
      else en++;
      continue;
    }
    const groups = t.split(/[.,]/);
    const thousands = groups.length > 2 && groups.slice(1).every((g) => g.length === 3) && groups[0].length <= 3;
    if (commas === 1 && groups[1].length !== 3) de++;
    else if (commas > 1 && thousands) en++;
    else if (dots > 1 && thousands) de++;
    else if (dots === 1 && groups[1].length !== 3 && groups[1].length <= 2) en++;
  }
  return de > en ? "de" : en > de ? "en" : lang;
}
/** A written number ("1.964,55", "3.150", "1,000,000", "8.8") as its whole part and decimals, or null when its marks
 *  make no number ("1.2.3", a version). `money`: a three-digit group after a single mark is thousands. */
export function parseNum(raw: string, style: Lang, money: boolean): Num | null {
  if (/^\d+$/.test(raw)) return { int: raw };
  const dots = (raw.match(/\./g) || []).length,
    commas = (raw.match(/,/g) || []).length;
  const grouped = (s: string, sep: string) => {
    const g = s.split(sep);
    return g[0].length >= 1 && g[0].length <= 3 && g.slice(1).every((x) => x.length === 3);
  };
  if (dots && commas) {
    const dec = raw.lastIndexOf(",") > raw.lastIndexOf(".") ? "," : ".",
      th = dec === "," ? "." : ",";
    const at = raw.lastIndexOf(dec),
      head = raw.slice(0, at),
      frac = raw.slice(at + 1);
    if (head.includes(dec) || !grouped(head, th)) return null;
    return { int: head.split(th).join(""), frac };
  }
  const sep = dots ? "." : ",",
    n = dots || commas;
  if (n > 1) return grouped(raw, sep) ? { int: raw.split(sep).join("") } : null;
  const [a, b] = raw.split(sep);
  if (b.length !== 3 || /^0/.test(a) || a.length > 3) return { int: a, frac: b };
  const thousands = money || (sep === "." ? style === "de" : style === "en");
  return thousands ? { int: a + b } : { int: a, frac: b };
}
/** A number's words: a whole number, or "eight point eight" / "acht Komma acht". */
export function numWords(x: Num, lang: Lang, g?: "m" | "f"): string {
  const whole =
    x.int.length > 1 && x.int.startsWith("0") && !x.frac
      ? digitByDigit(x.int, lang)
      : x.int.length >= 7 && !x.frac && !x.grouped
        ? digitByDigit(x.int, lang)
        : cardinal(x.int, lang, x.frac ? undefined : g);
  return x.frac ? `${whole} ${lang === "de" ? "Komma" : "point"} ${digitByDigit(x.frac, lang)}` : whole;
}
export const isOne = (x: Num) => !x.frac && /^0*1$/.test(x.int);
export const sign = (s: string | undefined, lang: Lang) =>
  !s ? "" : s === "+" ? "plus " : lang === "de" ? "minus " : "minus ";
