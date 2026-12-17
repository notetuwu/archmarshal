// The rules for decades, ranges, ordinals, fractions, numbers with units, signs and "per" (the last ones tried).
import { NOT_AFTER, NUM, SIGN, before, deEnding, isYear, numberSaid, plainNum } from "./context";
import { SCALE_RE, scaled } from "./dates-money";
import { cardinal, de99, digitByDigit, en99, ordinal, year } from "./numbers";
import { isOne, numWords, parseNum, sign, type Num } from "./parse";
import { FRACTIONS, SLASH_FRACTION } from "./text-words";
import { PER, UNIT_RE } from "./units";
import type { Rule } from "./context";

export const NUMBER_RULES: Rule[] = [
  // Decades: "1990s", "the 90s", "1990er".
  {
    re: /(?<![\d.,])(\d{2})?(\d)0(s|er)(?![\p{L}])/uy,
    say: (m, c) => {
      const tens = +m[2] * 10;
      if (m[3] === "s") {
        const w = m[1] ? year(+m[1] * 100 + tens, "en") : en99(tens);
        return m[1] && tens === 0 ? `${year(+m[1] * 100, "en")}s` : w.replace(/y$/, "ies");
      }
      return `${m[1] ? year(+m[1] * 100 + tens, "de") : de99(tens)}er`;
    },
  },
  // Number ranges: "3–5", "9–17 Uhr", "3-5" (the second number is said by the rules after this one).
  {
    re: /(?<=(?<![\d.,]\d*[.,])\b\d+)\s?(?:–|—|(?<=\d)-(?=\d)|\s-\s)\s?(?=[+\-−]?\d)/y,
    say: (_m, c) => (c.lang === "de" ? " bis " : " to "),
  },
  // Scientific: "1e6", "1.5e-3", "6.02E23".
  {
    re: /(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)[eE]([+\-−]?\d+)(?![\p{L}\d])/uy,
    say: (m, c) => {
      const [i, f] = m[1].split(/[.,]/),
        x: Num = { int: i, frac: f },
        e = m[2].replace(/^\+/, "").replace("−", "-");
      const exp = e.startsWith("-")
        ? `${c.lang === "de" ? "minus" : "minus"} ${cardinal(e.slice(1), c.lang)}`
        : cardinal(e, c.lang);
      return c.lang === "de"
        ? `${numWords(x, "de")} mal zehn hoch ${exp}`
        : `${numWords(x, "en")} times ten to the power of ${exp}`;
    },
  },
  // English ordinals: "2nd", "21st", "the 3rd".
  { re: /(?<![\p{L}\d.,])(\d+)(st|nd|rd|th)(?![\p{L}])/uy, say: (m, c) => ordinal(+m[1], c.lang, "e") },
  // German ordinals: "das 2. Angebot", "am 3. des Monats", "zum 5. Mal".
  {
    re: /(?<![\p{L}\d.,])(\d{1,3})\.(?=\s+(?:[A-ZÄÖÜ]\p{L}|des\b|der\b|(?:bis|und|oder)\s+\d{1,2}\.\s))/uy,
    say: (m, c, at) => {
      const end = deEnding(c, at, "");
      if (
        !end &&
        !/\b(?:der|die|das|ein|eine|einer|einem|einen|zum|am|im|beim|vom|zur|jede[nmrs]?)\s+$/i.test(before(c, at))
      )
        return null;
      return ordinal(+m[1], "de", end || "e");
    },
  },
  // Numbers: "#121", "Q3", "H1".
  {
    re: /#(\d+)(?![\p{L}\d])/uy,
    say: (m, c) =>
      `${c.lang === "de" ? "Nummer" : "number"} ${m[1].length > 6 ? digitByDigit(m[1], c.lang) : cardinal(m[1], c.lang)}`,
  },
  {
    re: /(?<![\p{L}\d])([QH])([1-4])(?![\p{L}\d])/uy,
    say: (m, c) => (m[1] === "H" && +m[2] > 2 ? null : `${m[1]} ${cardinal(m[2], c.lang)}`),
  },
  // Fractions: "½", "1½", "1/2", "3/5" (of), "24/7".
  {
    re: /(?<![\p{L}\d.,])(\d+)?\s?([½¼¾⅓⅔⅛⅕⅒])/uy,
    say: (m, c, at) => {
      const f = FRACTIONS[m[2]],
        de = c.lang === "de";
      if (!m[1]) {
        if (m[2] === "½" && /^\s+(?:of|so)\b/.test(c.text.slice(at + m[0].length))) return de ? "halb" : "half";
        return de ? f[2] : f[0];
      }
      if (de) return `${+m[1] === 1 ? "ein" : cardinal(m[1], "de")}${f[3]}`;
      return `${cardinal(m[1], "en")} ${f[1]}`;
    },
  },
  {
    re: /(?<![\p{L}\d.,\/])(\d{1,3})\/(\d{1,3})(?![\d\/]|[.,]\d)/uy,
    say: (m, c) => {
      const k = `${m[1]}/${m[2]}`,
        de = c.lang === "de";
      if (k === "24/7") return de ? "vierundzwanzig sieben" : "twenty-four seven";
      if (SLASH_FRACTION[k]) return SLASH_FRACTION[k][de ? 1 : 0];
      if (+m[1] > +m[2]) return null;
      return `${cardinal(m[1], c.lang)} ${de ? "von" : "of"} ${cardinal(m[2], c.lang)}`;
    },
  },
  // Times as "3x", sizes as "1920x1080", "3×4".
  {
    re: /(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)\s?[x×]\s?(\d+(?:[.,]\d+)?)(?![\p{L}\d])/uy,
    say: (m, c) => {
      const a = plainNum(m[1], c),
        b = plainNum(m[2], c);
      return `${a} ${c.lang === "de" ? "mal" : /×/.test(m[0]) ? "times" : "by"} ${b}`;
    },
  },
  {
    re: /(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)\s?x(?![\p{L}\d])/uy,
    say: (m, c) => (c.lang === "de" ? `${plainNum(m[1], c)} mal` : `${plainNum(m[1], c)} times`),
  },
  // A number, signed or not, with a scale or a unit after it: "-3 °C", "128k", "12 GB", "46%", "8.8 s", "+5".
  {
    re: new RegExp(
      String.raw`${NOT_AFTER}${SIGN}(${NUM})(?:\s?(${SCALE_RE})(?![\p{L}])|\s?(${UNIT_RE})(?![\p{L}\d]|\/\d))?`,
      "uy",
    ),
    say: (m, c, at) => {
      const raw = m[2],
        s = sign(m[1], c.lang);
      if ((m[3] && !(m[3] === "K" || m[3] === "M")) || (m[3] && /^\d+$/.test(raw))) {
        const x = parseNum(raw, c.style, false);
        if (!x) return null;
        if (m[3] === "K") return `${s}${numWords(x, c.lang)} K`;
        return s + scaled(x, m[3], c.lang);
      }
      if (/^\d{4}$/.test(raw) && !s && !m[4] && isYear(c, at, m[0].length, +raw)) return year(+raw, c.lang);
      const x = parseNum(raw, c.style, false);
      if (!x) return null;
      x.grouped = /[.,]/.test(raw) && !x.frac;
      // (German "ein" before a noun, "eine" before one that looks feminine: -e, -ung, -heit, -keit, -ion, -tät.)
      const noun =
        c.lang === "de" && isOne(x) && !m[4]
          ? /^\s+([A-ZÄÖÜ]\p{L}+)/u.exec(c.text.slice(at + m[0].length))?.[1]
          : undefined;
      const g = noun ? (/(?:e|ung|heit|keit|ion|tät)$/.test(noun) ? "f" : "m") : undefined;
      if (m[4]) return s + numberSaid(x, c.lang, m[4]);
      return s + numWords(x, c.lang, g);
    },
  },
  // Signs between numbers, and "about": "3 + 4", "2 * 3", "a = b", "< 5", "±2", "~5", "≈ 10", "&".
  {
    re: /(?<=[\d\s])\s?([+*÷=<>≤≥≠^])\s?(?=[\d\s])/y,
    say: (m, c) => {
      const W: Record<string, [string, string]> = {
        "+": ["plus", "plus"],
        "*": ["times", "mal"],
        "÷": ["divided by", "geteilt durch"],
        "=": ["equals", "gleich"],
        "<": ["less than", "kleiner als"],
        ">": ["greater than", "größer als"],
        "≤": ["at most", "höchstens"],
        "≥": ["at least", "mindestens"],
        "≠": ["is not", "ungleich"],
        "^": ["to the power of", "hoch"],
      };
      return ` ${W[m[1]][c.lang === "de" ? 1 : 0]} `;
    },
  },
  {
    re: /([±~≈])\s?(?=[+\-−]?\d)/y,
    say: (m, c) =>
      (
        ({ "±": ["plus or minus ", "plus minus "], "~": ["about ", "etwa "], "≈": ["about ", "ungefähr "] }) as Record<
          string,
          [string, string]
        >
      )[m[1]][c.lang === "de" ? 1 : 0],
  },
  { re: /\s?&\s?/y, say: (m, c) => (c.lang === "de" ? " und " : " and ") },
  // "per": "tokens/s", "€/Monat", "km/h" after a unit.
  {
    re: new RegExp(String.raw`(?<=[\p{L}€$£%°])\/(${Object.keys(PER).join("|")})(?![\p{L}\d])`, "uy"),
    say: (m, c) => (c.lang === "de" ? ` pro ${PER[m[1]][1]}` : ` per ${PER[m[1]][0]}`),
  },
];
