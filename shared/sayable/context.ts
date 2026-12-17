// What the rules share: a sentence's context, the pieces of their patterns, and how dates, times and money are said.
// ---- The rules ----------------------------------------------------------------------------------------------------
import { CURRENCY, MONTHS_DE, MONTHS_EN, MONTH_RE, SCALE_RE, scaled } from "./dates-money";
import type { Lang } from "./lang";
import { EN1, deInt, digitByDigit, en99, enInt, ordinal, year } from "./numbers";
import { isOne, numWords, parseNum, sign, type Num } from "./parse";
import { UNITS, UNIT_RE } from "./units";

export interface Ctx {
  lang: Lang;
  style: Lang;
  text: string;
}
export type Rule = { re: RegExp; say: (m: RegExpExecArray, c: Ctx, at: number) => string | null };
export const before = (c: Ctx, at: number, n = 40) => c.text.slice(Math.max(0, at - n), at);
export const NUM = String.raw`\d[\d.,]*\d|\d`;
export const NOT_AFTER = String.raw`(?<![\p{L}\d.,_/])`;
export const SIGN = String.raw`(?:(?<=^|[\s(\[:=~])([+\-−]))?`;
/** The German ending of an ordinal by the word before it: "am dritten", "der dritte", "dritter Oktober". */
export function deEnding(c: Ctx, at: number, bare: string): string {
  const w = /(\p{L}+)\s*$/u.exec(before(c, at))?.[1].toLowerCase() || "";
  if (/^(am|im|vom|zum|zur|beim|dem|den|des|bis|seit|ab|jeden|jedem|ihrem|seinem|deinem|meinem|einem|einen)$/.test(w))
    return "en";
  if (/^(der|die|das|jede|jeder|jedes|diese|dieser|dieses)$/.test(w)) return "e";
  return bare;
}
/** A date's words. `y`: the year's digits, or "". */
export function dateWords(c: Ctx, at: number, d: number, m: number, y: string, monthWord?: string): string | null {
  if (d < 1 || d > 31 || m < 1 || m > 12) return null;
  const yy = y ? (y.length === 2 ? 2000 + +y : +y) : 0;
  if (c.lang === "de")
    return `${ordinal(d, "de", deEnding(c, at, "er"))} ${monthWord || MONTHS_DE[m - 1]}${y ? ` ${year(yy, "de")}` : ""}`;
  return `${monthWord || MONTHS_EN[m - 1]} ${ordinal(d, "en")}${y ? `, ${year(yy, "en")}` : ""}`;
}
/** After a four-digit number: a unit, a scale or a currency (then it's an amount, not a year). */
const AMOUNT_AFTER = new RegExp(
  String.raw`^\s?(?:${UNIT_RE}|${SCALE_RE}|€|\$|£|EUR|USD|euros?|Euro|dollars?)(?![\p{L}])`,
  "u",
);
/** Before a four-digit number: what makes it a year (a month, a date, Q1, "in", "seit", a year and a dash…). */
const YEAR_BEFORE = new RegExp(
  String.raw`(?:\b${MONTH_RE}\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?|\b\d{1,2}\.\s?(?:\d{1,2}\.\s?|${MONTH_RE}\s+)|\b(?:Q[1-4]|H[12]|FY|CY)\s+|\b(?:in|since|until|till|during|year|years|im|Jahr|Jahre|Jahres|Jahren|seit|Anfang|Ende|Mitte|summer|winter|spring|autumn|fall|Sommer|Winter|Frühjahr|Frühling|Herbst|early|late|mid|circa|anno)\s+|\d{4}\s?[–—-]\s?|\d{4}\/)$`,
  "iu",
);
/** Whether a four-digit number is a year here (see the top). */
export function isYear(c: Ctx, at: number, len: number, n: number): boolean {
  if (n < 1000 || n > 2099) return false;
  const b = before(c, at),
    after = c.text.slice(at + len, at + len + 30);
  if (AMOUNT_AFTER.test(after)) return false;
  if (YEAR_BEFORE.test(b)) {
    // ("in 1500 ms" was caught above; "in 1500 files" is said as a year: rare for counts past 1000 in a sentence.)
    return n >= 1100 || /\b(?:Q[1-4]|H[12]|FY|year|Jahr)/i.test(b);
  }
  if (
    n >= 1900 &&
    /\b(?:from|to|of|by|between|and|or|before|after|around|von|bis|ab|vor|nach|zwischen|und|oder|um)\s+$/i.test(b)
  ) {
    if (
      /^\s*(?:$|[.,;:!?)\]–—-]|[a-zäöü])/.test(after) &&
      !(
        c.lang === "en" &&
        /^\s+(?!(?:to|and|or|was|were|is|the|we|i|it|there|when|in|on|at|for|until|till|then|with|as|but)\b)[a-z]/.test(
          after,
        )
      )
    )
      return true;
  }
  return false;
}
/** A number at `at` as said, with its unit if one follows. */
export function numberSaid(x: Num, lang: Lang, unit?: string): string {
  if (!unit) return numWords(x, lang);
  const u = UNITS[unit];
  if (!u) return numWords(x, lang);
  const one = isOne(x);
  if (lang === "de") return `${numWords(x, "de", one ? u[4] || "m" : undefined)} ${one ? u[2] : u[3]}`;
  return `${numWords(x, "en")} ${one ? u[0] : u[1]}`;
}
/** A number alone, as plain words (for "3x", "1920x1080"). */
export function plainNum(raw: string, c: Ctx): string {
  const x = parseNum(raw, c.style, false);
  return x ? numWords(x, c.lang) : digitByDigit(raw, c.lang);
}
export function timeWords(h: number, mi: number, sec: number | undefined, ap: string, lang: Lang): string {
  const secs =
    sec !== undefined && sec > 0
      ? lang === "de"
        ? ` und ${deInt(sec)} ${sec === 1 ? "Sekunde" : "Sekunden"}`
        : ` and ${enInt(sec)} ${sec === 1 ? "second" : "seconds"}`
      : "";
  if (lang === "de") {
    const hh = ap.toLowerCase() === "p" && h < 12 ? h + 12 : h;
    return `${hh === 1 ? "ein" : deInt(hh)} Uhr${mi ? ` ${deInt(mi)}` : ""}${secs}`;
  }
  let suffix = ap ? ` ${ap.toLowerCase()}.m.` : "",
    hh = h;
  if (!ap && h > 12 && h < 24) {
    hh = h - 12;
    suffix = " p.m.";
  }
  if (!ap && (h === 0 || h === 24)) {
    if (mi === 0 && !secs) return "midnight";
    hh = 12;
    suffix = " a.m.";
  }
  const m = mi === 0 ? (suffix ? "" : " o'clock") : mi < 10 ? ` oh ${EN1[mi]}` : ` ${en99(mi)}`;
  return `${enInt(hh)}${m}${suffix}${secs}`;
}
export function money(
  sg: string | undefined,
  raw: string,
  scale: string | undefined,
  cur: string,
  c: Ctx,
): string | null {
  const x = parseNum(raw, c.style, true);
  if (!x) return null;
  const s = sign(sg, c.lang),
    w = CURRENCY[cur][c.lang];
  if (scale) return `${s}${scaled(x, scale, c.lang)} ${w[1]}`;
  if (x.frac && x.frac.length > 2) return `${s}${numWords(x, c.lang)} ${w[1]}`;
  const cents = x.frac ? +x.frac.padEnd(2, "0") : 0,
    whole = Number(x.int.replace(/^0+(?=\d)/, ""));
  const units = `${numWords({ int: x.int }, c.lang, "m")} ${whole === 1 ? w[0] : w[1]}`;
  const centWords = `${c.lang === "de" ? (cents === 1 ? "ein" : deInt(cents)) : enInt(cents)} ${cents === 1 ? w[2] : w[3]}`;
  if (!cents) return s + units;
  if (!whole) return s + centWords;
  return `${s}${units} ${c.lang === "de" ? "und" : "and"} ${centWords}`;
}
