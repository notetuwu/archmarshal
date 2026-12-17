// The rules for phone numbers, versions, money and year ranges.
import { NUM, SIGN, before, money } from "./context";
import { SCALE_RE, currencyOf } from "./dates-money";
import { cardinal, de99, digitByDigit, en99, year } from "./numbers";
import type { Rule } from "./context";
export const PHONE_WORDS =
  /\b(?:call|phone|tel|telephone|fax|mobile|cell|number|ruf|rufe|anrufen|telefon|telefonnummer|nummer|handy|mobil|unter|whatsapp)\b\.?:?\s*(?:\p{L}+\s+){0,2}$/iu;

export const MONEY_RULES: Rule[] = [
  // Phone numbers: "+49 30 1234567", "030 1234567", "(030) 123-4567", or digits after "call", "Telefon", "unter".
  {
    re: /(?<![\p{L}\d.,])(\+\d{1,3}|\(?0\d{1,5}\)?|\d{2,6})(?:[ \/-]\(?\d{2,}\)?){0,5}(?![\d.,]\d|\p{L})/uy,
    say: (m, c, at) => {
      const digits = m[0].replace(/\D/g, "");
      const lead = /^[+(0]/.test(m[0]) && m[0] !== "0";
      if (digits.length < 6 || !(lead || PHONE_WORDS.test(before(c, at)))) return null;
      if (!lead && !/[ \/-]/.test(m[0]) && digits.length < 6) return null;
      return m[0]
        .split(/[ \/-]+/)
        .map((g) => `${g.startsWith("+") ? "plus " : ""}${digitByDigit(g, c.lang)}`)
        .join(", ");
    },
  },
  // Versions: "0.2.29", "v1.2", "Version 2.10", an address "192.168.0.1".
  {
    re: /(?<![\p{L}\d.,])(v|V)?(\d+(?:\.\d+){2,})(?![\d]|\.\d)/uy,
    say: (m, c, at) => {
      const parts = m[2].split(".");
      if (!m[1] && parts.slice(1).every((p) => p.length === 3) && parts[0].length <= 3) return null;
      const ip = parts.length === 4 && parts.every((p) => +p <= 255) && !m[1] && !/version\s*$/i.test(before(c, at));
      const dot = ip ? (c.lang === "de" ? " Punkt " : " dot ") : c.lang === "de" ? " Punkt " : " point ";
      return (
        (m[1] ? "version " : "") +
        parts.map((p) => (p.length > 1 && p.startsWith("0") ? digitByDigit(p, c.lang) : cardinal(p, c.lang))).join(dot)
      );
    },
  },
  {
    re: /(?<![\p{L}\d.,])(?:(v|V)(\d+)\.(\d+)|(?<=\b(?:[Vv]ersion|[Rr]elease)\s)(\d+)\.(\d+))(?![\d]|\.\d)/uy,
    say: (m, c) => {
      const a = m[2] ?? m[4],
        b = m[3] ?? m[5];
      const dot = c.lang === "de" ? " Punkt " : " point ";
      return (
        (m[1] ? "version " : "") +
        cardinal(a, c.lang) +
        dot +
        (b.length > 1 && b.startsWith("0") ? digitByDigit(b, c.lang) : cardinal(b, c.lang))
      );
    },
  },
  // Money, the currency first: "€12", "-$5.50", "$1,234.56", "€1.2M", "EUR 12,50".
  {
    re: new RegExp(
      String.raw`(?<![\p{L}\d])([+\-−])?(€|\$|£|EUR|USD|GBP|CHF)\s?([+\-−])?(${NUM})(?:\s?(${SCALE_RE})(?![\p{L}]))?`,
      "uy",
    ),
    say: (m, c) => money(m[1] || m[3], m[4], m[5], currencyOf(m[2])!, c),
  },
  // Money, the currency after: "1.964,55 €", "37,97 euros", "-24,99 €", "3 Mio. €", "4,99 EUR".
  {
    re: new RegExp(
      String.raw`(?<![\p{L}\d.,])${SIGN}(${NUM})(?:,[-–]{1,2})?(?:\s?(${SCALE_RE}))?\s?(€|\$|£|EUR|USD|GBP|CHF|[Ee]uros?|[Dd]ollars?|[Pp]ounds?|Pfund|Franken)(?![\p{L}])`,
      "uy",
    ),
    say: (m, c) => money(m[1], m[2], m[3], currencyOf(m[4])!, c),
  },
  // Year ranges: "2024/25", "2024–2025", "2024-25".
  {
    re: /(?<![\d.,\/])(\d{4})\s?([\/–—-])\s?(\d{4}|\d{2})(?![\d\/])/y,
    say: (m, c) => {
      const a = +m[1],
        b = m[3].length === 2 ? Math.floor(a / 100) * 100 + +m[3] : +m[3];
      if (a < 1000 || a > 2099 || b <= a || b - a > 200) return null;
      // ("2024/25" is a season or a school year: "vierundzwanzig fünfundzwanzig", "twenty twenty-four to twenty-five".)
      const to = c.lang === "de" ? (m[2] === "/" ? " " : " bis ") : " to ";
      return (
        year(a, c.lang) + to + (m[3].length === 2 ? (c.lang === "de" ? de99(+m[3]) : en99(+m[3])) : year(b, c.lang))
      );
    },
  },
];
