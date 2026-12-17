// Words for months, currencies and scales ("Mio.", "k") said after numbers.
// ---- Words for things ---------------------------------------------------------------------------------------------
import type { Lang } from "./lang";
import { isOne, numWords, type Num } from "./parse";

export const MONTHS_EN = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const MONTHS_DE = [
  "Januar",
  "Februar",
  "März",
  "April",
  "Mai",
  "Juni",
  "Juli",
  "August",
  "September",
  "Oktober",
  "November",
  "Dezember",
];
export const MONTH_SHORT: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  mär: 3,
  apr: 4,
  may: 5,
  mai: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  sept: 9,
  oct: 10,
  okt: 10,
  nov: 11,
  dec: 12,
  dez: 12,
};
/** The month a word names (1–12), or 0. */
export function monthOf(w: string): number {
  const l = w.toLowerCase().replace(/\.$/, "");
  const i = MONTHS_EN.findIndex((m) => m.toLowerCase() === l),
    j = MONTHS_DE.findIndex((m) => m.toLowerCase() === l);
  return i >= 0 ? i + 1 : j >= 0 ? j + 1 : MONTH_SHORT[l] || 0;
}
export const MONTH_RE = String.raw`(?:${MONTHS_EN.join("|")}|${MONTHS_DE.join("|")}|(?:Jan|Feb|Mar|Mär|Apr|Jun|Jul|Aug|Sept?|Oct|Okt|Nov|Dec|Dez)\.?)`;

/** Currencies: [singular, plural, cent, cents] in English and German. */
export const CURRENCY: Record<string, { en: [string, string, string, string]; de: [string, string, string, string] }> =
  {
    eur: { en: ["euro", "euros", "cent", "cents"], de: ["Euro", "Euro", "Cent", "Cent"] },
    usd: { en: ["dollar", "dollars", "cent", "cents"], de: ["Dollar", "Dollar", "Cent", "Cent"] },
    gbp: { en: ["pound", "pounds", "penny", "pence"], de: ["Pfund", "Pfund", "Penny", "Pence"] },
    chf: { en: ["Swiss franc", "Swiss francs", "centime", "centimes"], de: ["Franken", "Franken", "Rappen", "Rappen"] },
  };
export function currencyOf(w: string): string | null {
  const l = w.toLowerCase();
  if (w === "€" || l === "eur" || /^euros?$/.test(l)) return "eur";
  if (w === "$" || l === "usd" || /^dollars?$/.test(l)) return "usd";
  if (w === "£" || l === "gbp" || /^pounds?$/.test(l) || l === "pfund") return "gbp";
  if (l === "chf" || l === "franken") return "chf";
  return null;
}
/** Scales after a number: "1.2M", "3 Mio.", "5k". */
export const SCALE: Record<string, { en: string; de: [string, string]; f?: boolean }> = {
  k: { en: "thousand", de: ["tausend", "tausend"] },
  K: { en: "thousand", de: ["tausend", "tausend"] },
  M: { en: "million", de: ["Million", "Millionen"], f: true },
  Mio: { en: "million", de: ["Million", "Millionen"], f: true },
  million: { en: "million", de: ["Million", "Millionen"], f: true },
  Million: { en: "million", de: ["Million", "Millionen"], f: true },
  Millionen: { en: "million", de: ["Million", "Millionen"], f: true },
  bn: { en: "billion", de: ["Milliarde", "Milliarden"], f: true },
  Mrd: { en: "billion", de: ["Milliarde", "Milliarden"], f: true },
  billion: { en: "billion", de: ["Milliarde", "Milliarden"], f: true },
  Milliarden: { en: "billion", de: ["Milliarde", "Milliarden"], f: true },
};
export const SCALE_RE = String.raw`(?:k|K|M|Mio\.?|Mrd\.?|bn|million|Million|Millionen|billion|Milliarden)`;
export function scaled(x: Num, scale: string | undefined, lang: Lang): string {
  const s = scale ? SCALE[scale.replace(/\.$/, "")] : undefined;
  if (!s) return numWords(x, lang);
  if (lang === "en") return `${numWords(x, lang)} ${s.en}`;
  if (s.de[0] === "tausend") return `${numWords(x, lang)} tausend`;
  return `${isOne(x) ? "eine" : numWords(x, lang)} ${isOne(x) ? s.de[0] : s.de[1]}`;
}
