// The rules for dates, times and ratios.
import { before, dateWords, timeWords } from "./context";
import { MONTHS_DE, MONTHS_EN, MONTH_RE, monthOf } from "./dates-money";
import { cardinal, ordinal, year } from "./numbers";
import type { Rule } from "./context";

export const DATE_RULES: Rule[] = [
  // ISO dates and times: "2026-12-13", "2026-12-13T09:30".
  {
    re: /(?<![\d.\/-])(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?(?![\d])/y,
    say: (m, c, at) => {
      const d = dateWords(c, at, +m[3], +m[2], m[1]);
      return d && m[4] ? `${d}, ${timeWords(+m[4], +m[5], undefined, "", c.lang)}` : d;
    },
  },
  // German dates: "13.12.2026", "3.10.", "13.12.26".
  {
    re: /(?<![\d.,])(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?(?![\d])/y,
    say: (m, c, at) => {
      if (m[3] && m[3].length === 2 && c.lang !== "de") return null;
      // (Without a year, "15.12.", only in German and not after a version or a chapter: "TypeScript 5.4.", "Kapitel 3.1.")
      if (
        !m[3] &&
        (c.lang !== "de" ||
          !/^(?:\s|$|[,;:!?)])/.test(c.text.slice(at + m[0].length)) ||
          /(?:\b(?:[Vv]ersion|v|Kapitel|Abschnitt|section|chapter)|\p{Lu}\p{L}*[a-z]\p{Lu}\p{L}*)\s*$/u.test(
            before(c, at),
          ))
      )
        return null;
      return dateWords(c, at, +m[1], +m[2], m[3] || "");
    },
  },
  // Slashed dates: "12/13/2026" (month first in English, unless it can't be), "13/12/2026".
  {
    re: /(?<![\d\/.])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?![\d\/])/y,
    say: (m, c, at) => {
      const a = +m[1],
        b = +m[2];
      const md = a <= 12 && (b > 12 || c.lang === "en");
      return dateWords(c, at, md ? b : a, md ? a : b, m[3]);
    },
  },
  // "October 29, 2025", "Oct. 29th".
  {
    re: new RegExp(
      String.raw`(?<![\p{L}])(${MONTH_RE})\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?(?![\d:.,]\d|\p{L})`,
      "uy",
    ),
    say: (m, c, at) => {
      const mo = monthOf(m[1]);
      if (!mo) return null;
      const w = m[1].replace(/\.$/, "");
      const word = w.length > 3 ? w : (c.lang === "de" ? MONTHS_DE : MONTHS_EN)[mo - 1];
      return dateWords({ ...c, lang: "en" }, at, +m[2], mo, m[3] || "", word)?.replace(/^/, "") ?? null;
    },
  },
  // "20 November", "20th November 2025", "3. Oktober", "am 3. Oktober 2025".
  {
    re: new RegExp(
      String.raw`(?<![\d.,])(\d{1,2})(\.|st|nd|rd|th)?\s(?:of\s)?(${MONTH_RE})(?:,?\s(\d{4}))?(?![\p{L}])`,
      "uy",
    ),
    say: (m, c, at) => {
      const d = +m[1],
        mo = monthOf(m[3]);
      if (!mo || d < 1 || d > 31) return null;
      const w = m[3].replace(/\.$/, ""),
        word = w.length > 3 ? w : (c.lang === "de" ? MONTHS_DE : MONTHS_EN)[mo - 1];
      if (c.lang === "de") return dateWords(c, at, d, mo, m[4] || "", word);
      const the = /\bthe\s+$/i.test(before(c, at)) ? "" : "the ";
      return `${the}${ordinal(d, "en")} of ${word}${m[4] ? `, ${year(+m[4], "en")}` : ""}`;
    },
  },
  // Times: "9:30", "17:00 Uhr", "5:30pm", "9.30 Uhr", "5pm", "11 a.m.".
  {
    re: /(?<![\d.,:])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s?([ap])\.?\s?m\.?(?![\p{L}]))?(\s?Uhr\b)?(?![\d:])/iuy,
    say: (m, c) => {
      const h = +m[1],
        mi = +m[2];
      if (h > 24 || mi > 59) return null;
      return timeWords(h, mi, m[3] ? +m[3] : undefined, m[4] || "", c.lang);
    },
  },
  // A ratio or a score: "3:1", "2:0".
  {
    re: /(?<![\d.,:])(\d{1,3}):(\d{1,3})(?![\d:])/y,
    say: (m, c) =>
      m[2].length === 2 && +m[1] <= 24
        ? null
        : `${cardinal(m[1], c.lang)} ${c.lang === "de" ? "zu" : "to"} ${cardinal(m[2], c.lang)}`,
  },
  {
    re: /(?<![\d.,:])(\d{1,2})\.(\d{2})\s?Uhr\b/uy,
    say: (m, c) => {
      const h = +m[1],
        mi = +m[2];
      if (h > 24 || mi > 59) return null;
      return timeWords(h, mi, undefined, "", c.lang);
    },
  },
  {
    re: /(?<![\d.,:])(\d{1,2})\s?([ap])\.?\s?m\b\.?/iuy,
    say: (m, c) => {
      const h = +m[1];
      if (h < 1 || h > 12) return null;
      return timeWords(h, 0, undefined, m[2], c.lang);
    },
  },
];
