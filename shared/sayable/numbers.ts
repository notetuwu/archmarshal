// Whole numbers, ordinals and years as words, in English and German.
import type { Lang } from "./lang";

// ---- Numbers as words ------------------------------------------------------------------------------------------------

export const EN1 =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
export const EN10 = ",,twenty,thirty,forty,fifty,sixty,seventy,eighty,ninety".split(",");
export const en99 = (n: number) => (n < 20 ? EN1[n] : EN10[Math.floor(n / 10)] + (n % 10 ? `-${EN1[n % 10]}` : ""));
export const en999 = (n: number) =>
  [Math.floor(n / 100) ? `${EN1[Math.floor(n / 100)]} hundred` : "", n % 100 ? en99(n % 100) : ""]
    .filter(Boolean)
    .join(" ");
export const EN_BIG = ["", " thousand", " million", " billion", " trillion"];
export function enInt(n: number): string {
  if (n === 0) return "zero";
  const parts: string[] = [];
  for (let k = 0; n > 0; k++, n = Math.floor(n / 1000)) if (n % 1000) parts.unshift(en999(n % 1000) + EN_BIG[k]);
  return parts.join(" ");
}
export const DE1 =
  "null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn".split(
    " ",
  );
export const DE10 = ",,zwanzig,dreißig,vierzig,fünfzig,sechzig,siebzig,achtzig,neunzig".split(",");
export const de99 = (n: number) =>
  n < 20 ? DE1[n] : n % 10 ? `${n % 10 === 1 ? "ein" : DE1[n % 10]}und${DE10[Math.floor(n / 10)]}` : DE10[n / 10];
/** Up to 999; `before`: a word follows in the same compound ("dreihunderteintausend"). A final "eins" after
 *  "hundert" or "tausend" stands apart: the voice said "dreihunderteins" as "dreihundert-teins", and "dreihundert
 *  eins" right (heard back by the recogniser, both voices). */
export const de999 = (n: number, before = false) => {
  const h = Math.floor(n / 100),
    r = n % 100;
  return (
    (h ? `${h === 1 ? "ein" : DE1[h]}hundert` : "") +
    (r === 1 ? (before ? "ein" : h ? " eins" : "eins") : r ? de99(r) : "")
  );
};
export const DE_BIG: [number, string, string][] = [
  [1e12, "Billion", "Billionen"],
  [1e9, "Milliarde", "Milliarden"],
  [1e6, "Million", "Millionen"],
];
export function deInt(n: number): string {
  if (n === 0) return "null";
  const words: string[] = [];
  for (const [v, one, many] of DE_BIG) {
    const q = Math.floor(n / v);
    if (q) {
      words.push(q === 1 ? `eine ${one}` : `${deInt(q).replace(/ ?eins$/, "ein")} ${many}`);
      n %= v;
    }
  }
  if (n) {
    const t = Math.floor(n / 1000),
      r = n % 1000;
    words.push((t ? `${t === 1 ? "ein" : de999(t, true)}tausend` : "") + (r === 1 && t ? " eins" : r ? de999(r) : ""));
  }
  return words.join(" ");
}
/** A whole number in words; in German, 1 before a noun is "ein" or "eine" (`g`). Past 15 digits: the digits. */
export function cardinal(digits: string, lang: Lang, g?: "m" | "f"): string {
  const d = digits.replace(/^0+(?=\d)/, "");
  if (d.length > 15) return digitByDigit(d, lang);
  const n = Number(d);
  if (lang === "de" && n === 1 && g) return g === "f" ? "eine" : "ein";
  return lang === "de" ? deInt(n) : enInt(n);
}
export const DIGIT = { en: EN1.slice(0, 10), de: DE1.slice(0, 10) };
export const digitByDigit = (s: string, lang: Lang) =>
  [...s]
    .filter((c) => /\d/.test(c))
    .map((c) => DIGIT[lang][+c])
    .join(" ");
/** "first", "twenty-first", "hundredth"; "erste", "einundzwanzigsten" (German `end`: "e", "en", "er"). */
export function ordinal(n: number, lang: Lang, end = "e"): string {
  if (lang === "en") {
    const w = enInt(n),
      m = /(\w+)$/.exec(w)!,
      last = m[1];
    const SPECIAL: Record<string, string> = {
      one: "first",
      two: "second",
      three: "third",
      five: "fifth",
      eight: "eighth",
      nine: "ninth",
      twelve: "twelfth",
    };
    const o = SPECIAL[last] || (last.endsWith("y") ? `${last.slice(0, -1)}ieth` : `${last}th`);
    return w.slice(0, m.index) + o;
  }
  const r = n % 100;
  if (r > 0 && r < 20) {
    const STEM = [
      "",
      "erst",
      "zweit",
      "dritt",
      "viert",
      "fünft",
      "sechst",
      "siebt",
      "acht",
      "neunt",
      "zehnt",
      "elft",
      "zwölft",
    ];
    const stem = STEM[r] || `${DE1[r]}t`;
    return (n >= 100 ? deInt(n - r) : "") + stem + end;
  }
  return `${deInt(n)}st${end}`;
}
/** A year: "twenty twenty-five", "two thousand five", "nineteen oh five"; "zweitausendfünfundzwanzig", "neunzehnhundertneunundneunzig". */
export function year(n: number, lang: Lang): string {
  const hi = Math.floor(n / 100),
    lo = n % 100;
  if (lang === "de") return n >= 1100 && n < 2000 ? `${de99(hi)}hundert${lo ? de99(lo) : ""}` : deInt(n);
  if (n >= 2000 && n < 2010) return enInt(n);
  if (n % 1000 === 0) return enInt(n);
  return `${en99(hi)} ${lo === 0 ? "hundred" : lo < 10 ? `oh ${EN1[lo]}` : en99(lo)}`;
}
