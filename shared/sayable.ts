// Text made sayable: numbers, dates, times, money, units, versions, phone numbers, paths and abbreviations written out
// as the words a person would say, in English or German. The voice (server/speech.ts, Supertonic) reads the letters
// it's given and has no such step of its own: "1.964,55 €" came out as "1.64 SB55", "9:30" as "930". Each sentence
// goes through `sayable` just before it is said; the page uses `spoken` to know how long each written word lasts
// when said (src/voice/pace.ts), and `languageOf` and `SENTENCE_END` are shared by both sides.
//
// Telling German-style from English-style numbers ("1.000" is a thousand or one point zero):
//   - both a dot and a comma: the last one is the decimal mark ("1.964,55", "1,234.56");
//   - one mark, more than once, in groups of three: thousands ("1.000.000", "1,000,000");
//   - one mark once, not followed by exactly three digits: decimal ("8.8", "37,97", "0,5");
//   - one mark once with three digits after ("3.150", "2,500"): thousands when the number is money, or when the
//     sentence's numbers are written that way (its other numbers vote: "1.964,55" is German, "1,234.56" English,
//     "4,99" German, "8.8" English; no votes: the sentence's language); else a decimal. A leading "0" ("0.125") or
//     more than three digits before it ("1234.567") is always a decimal.
//   Where it can be wrong: "1.500" alone in an English sentence with no other number and no currency is read 1.5,
//   "2,500" alone in a German one 2.5.
// Years against counts: four digits from 1000 to 2099, without marks, read as a year ("twenty twenty-five",
// "zweitausendfünfundzwanzig") after a month, a date, Q1–Q4, H1/H2, FY, a season, a dash or slash to another year,
// or words like in/since/until/during/im/seit/Jahr; after from/to/of/by/between/von/bis/ab/vor/nach only from 1900
// to 2099 and when no noun follows. Else a count. Wrong for "in 2000 files" (said as a year).
// When unsure, the digits are said: nothing is dropped.

export type Lang = "en" | "de";

// ---- Which language ---------------------------------------------------------------------------------------------------

const GERMAN =
  /\b(und|der|die|das|ist|nicht|ich|ein|eine|mit|auf|für|den|dem|sich|auch|es|zu|von|wir|sie|du|wie|kann|wird|sind|oder|aber|noch|nur|schon|hier|wenn|dass|bitte|danke|im|bis|uhr|dann|waren|hat|hast|habe|haben|mehr|sehr|dein|deine|deiner|deinen|mein|meine|über|nach|bei|vom|zum|zur|des|einen|einem|keine|kein|jetzt|heute|ihre|ihren|ihrem|kommt|gibt|wurde|wurden|werden|alle|diese|dieser|gestern|morgen|januar|februar|märz|mai|juni|juli|oktober|dezember)\b/gi;
const ENGLISH =
  /\b(the|and|is|are|not|you|with|for|this|that|of|to|it|was|be|have|can|will|or|but|on|in|what|your|from|were|which|there|has|had|would|should|been|they|their|we|our|just|now|about|january|february|march|may|june|july|october|december)\b/gi;
/** Which language a piece of text is in, for the voice: German when it looks German, else English. `around`: the
 *  language of the text around it, taken when this piece has too few words to go by ("1.964,55 € netto."). */
export function languageOf(text: string, around?: Lang): Lang {
  const de = (text.match(GERMAN) || []).length + (/[äöüßÄÖÜ]/.test(text) ? 2 : 0),
    en = (text.match(ENGLISH) || []).length;
  if (around && Math.abs(de - en) < 2) return around;
  return de > en ? "de" : "en";
}

// ---- Where a sentence ends ------------------------------------------------------------------------------------------

const MONTH_WORDS =
  "January|February|March|April|May|June|July|August|September|October|November|December|Januar|Februar|März|Mai|Juni|Juli|Oktober|Dezember|Jan|Feb|Mar|Mär|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Okt|Nov|Dec|Dez";
/** Where a sentence ends: after . ! ? or … (and a closing quote or bracket), before what doesn't go on in small
 *  letters; not after an abbreviation ("e.g.", "z. B.", "Nr.", a single letter), not in "am 3. Oktober" or "das 2.
 *  Angebot"; and at every line's end. The same on the page (src/voice/speak.ts, pace.ts) and on the server. */
export const SENTENCE_END = new RegExp(
  String.raw`(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|bzw|ca|Nr|No|Abs|usw|inkl|incl|approx|evtl|ggf|vgl|bzgl|Tel|Str|Mio|Mrd|Tsd|[A-Za-zÄÖÜäöü])\.)(?<!\b\d{1,2}\.(?=\s+(?:${MONTH_WORDS})\b))(?<!\b(?:[Aa]m|[Ii]m|[Vv]om|[Zz]um|[Zz]ur|[Bb]eim|[Dd]er|[Dd]ie|[Dd]as|[Dd]em|[Dd]en|[Dd]es|[Bb]is|[Ss]eit|[Aa]b|[Jj]ede[nmrs]?)\s+\d{1,3}\.)(?<=[.!?…]["')\]]*)\s+(?=[^a-zäöü])|\n+`,
);
/** The same, as a search for every end in a text that goes on after it (`g`), the space after it not counted in. */
export const SENTENCE_ENDS = new RegExp(
  SENTENCE_END.source.replace(/\|\\n\+$/, "").replace(/\(\?=\[\^a-zäöü\]\)$/, "(?=[^a-zäöü\\s])"),
  "g",
);

// ---- Numbers as words ------------------------------------------------------------------------------------------------

const EN1 =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const EN10 = ",,twenty,thirty,forty,fifty,sixty,seventy,eighty,ninety".split(",");
const en99 = (n: number) => (n < 20 ? EN1[n] : EN10[Math.floor(n / 10)] + (n % 10 ? `-${EN1[n % 10]}` : ""));
const en999 = (n: number) =>
  [Math.floor(n / 100) ? `${EN1[Math.floor(n / 100)]} hundred` : "", n % 100 ? en99(n % 100) : ""]
    .filter(Boolean)
    .join(" ");
const EN_BIG = ["", " thousand", " million", " billion", " trillion"];
function enInt(n: number): string {
  if (n === 0) return "zero";
  const parts: string[] = [];
  for (let k = 0; n > 0; k++, n = Math.floor(n / 1000)) if (n % 1000) parts.unshift(en999(n % 1000) + EN_BIG[k]);
  return parts.join(" ");
}
const DE1 =
  "null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn".split(
    " ",
  );
const DE10 = ",,zwanzig,dreißig,vierzig,fünfzig,sechzig,siebzig,achtzig,neunzig".split(",");
const de99 = (n: number) =>
  n < 20 ? DE1[n] : n % 10 ? `${n % 10 === 1 ? "ein" : DE1[n % 10]}und${DE10[Math.floor(n / 10)]}` : DE10[n / 10];
/** Up to 999; `before`: a word follows in the same compound ("dreihunderteintausend"). A final "eins" after
 *  "hundert" or "tausend" stands apart: the voice said "dreihunderteins" as "dreihundert-teins", and "dreihundert
 *  eins" right (heard back by the recogniser, both voices). */
const de999 = (n: number, before = false) => {
  const h = Math.floor(n / 100),
    r = n % 100;
  return (
    (h ? `${h === 1 ? "ein" : DE1[h]}hundert` : "") +
    (r === 1 ? (before ? "ein" : h ? " eins" : "eins") : r ? de99(r) : "")
  );
};
const DE_BIG: [number, string, string][] = [
  [1e12, "Billion", "Billionen"],
  [1e9, "Milliarde", "Milliarden"],
  [1e6, "Million", "Millionen"],
];
function deInt(n: number): string {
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
function cardinal(digits: string, lang: Lang, g?: "m" | "f"): string {
  const d = digits.replace(/^0+(?=\d)/, "");
  if (d.length > 15) return digitByDigit(d, lang);
  const n = Number(d);
  if (lang === "de" && n === 1 && g) return g === "f" ? "eine" : "ein";
  return lang === "de" ? deInt(n) : enInt(n);
}
const DIGIT = { en: EN1.slice(0, 10), de: DE1.slice(0, 10) };
const digitByDigit = (s: string, lang: Lang) =>
  [...s]
    .filter((c) => /\d/.test(c))
    .map((c) => DIGIT[lang][+c])
    .join(" ");
/** "first", "twenty-first", "hundredth"; "erste", "einundzwanzigsten" (German `end`: "e", "en", "er"). */
function ordinal(n: number, lang: Lang, end = "e"): string {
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
function year(n: number, lang: Lang): string {
  const hi = Math.floor(n / 100),
    lo = n % 100;
  if (lang === "de") return n >= 1100 && n < 2000 ? `${de99(hi)}hundert${lo ? de99(lo) : ""}` : deInt(n);
  if (n >= 2000 && n < 2010) return enInt(n);
  if (n % 1000 === 0) return enInt(n);
  return `${en99(hi)} ${lo === 0 ? "hundred" : lo < 10 ? `oh ${EN1[lo]}` : en99(lo)}`;
}

// ---- Reading a written number ---------------------------------------------------------------------------------------

/** A number's whole part and decimals; `grouped`: written with thousands marks (so a long one is still a count). */
interface Num {
  int: string;
  frac?: string;
  grouped?: boolean;
}
/** Which way the sentence writes its numbers: German ("1.964,55", "4,99"), English ("1,234.56", "8.8"), or neither. */
function numberStyle(text: string, lang: Lang): Lang {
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
function parseNum(raw: string, style: Lang, money: boolean): Num | null {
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
function numWords(x: Num, lang: Lang, g?: "m" | "f"): string {
  const whole =
    x.int.length > 1 && x.int.startsWith("0") && !x.frac
      ? digitByDigit(x.int, lang)
      : x.int.length >= 7 && !x.frac && !x.grouped
        ? digitByDigit(x.int, lang)
        : cardinal(x.int, lang, x.frac ? undefined : g);
  return x.frac ? `${whole} ${lang === "de" ? "Komma" : "point"} ${digitByDigit(x.frac, lang)}` : whole;
}
const isOne = (x: Num) => !x.frac && /^0*1$/.test(x.int);
const sign = (s: string | undefined, lang: Lang) =>
  !s ? "" : s === "+" ? "plus " : lang === "de" ? "minus " : "minus ";

// ---- Words for things ---------------------------------------------------------------------------------------------

const MONTHS_EN = [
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
const MONTHS_DE = [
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
const MONTH_SHORT: Record<string, number> = {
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
function monthOf(w: string): number {
  const l = w.toLowerCase().replace(/\.$/, "");
  const i = MONTHS_EN.findIndex((m) => m.toLowerCase() === l),
    j = MONTHS_DE.findIndex((m) => m.toLowerCase() === l);
  return i >= 0 ? i + 1 : j >= 0 ? j + 1 : MONTH_SHORT[l] || 0;
}
const MONTH_RE = String.raw`(?:${MONTHS_EN.join("|")}|${MONTHS_DE.join("|")}|(?:Jan|Feb|Mar|Mär|Apr|Jun|Jul|Aug|Sept?|Oct|Okt|Nov|Dec|Dez)\.?)`;

/** Currencies: [singular, plural, cent, cents] in English and German. */
const CURRENCY: Record<string, { en: [string, string, string, string]; de: [string, string, string, string] }> = {
  eur: { en: ["euro", "euros", "cent", "cents"], de: ["Euro", "Euro", "Cent", "Cent"] },
  usd: { en: ["dollar", "dollars", "cent", "cents"], de: ["Dollar", "Dollar", "Cent", "Cent"] },
  gbp: { en: ["pound", "pounds", "penny", "pence"], de: ["Pfund", "Pfund", "Penny", "Pence"] },
  chf: { en: ["Swiss franc", "Swiss francs", "centime", "centimes"], de: ["Franken", "Franken", "Rappen", "Rappen"] },
};
function currencyOf(w: string): string | null {
  const l = w.toLowerCase();
  if (w === "€" || l === "eur" || /^euros?$/.test(l)) return "eur";
  if (w === "$" || l === "usd" || /^dollars?$/.test(l)) return "usd";
  if (w === "£" || l === "gbp" || /^pounds?$/.test(l) || l === "pfund") return "gbp";
  if (l === "chf" || l === "franken") return "chf";
  return null;
}
/** Scales after a number: "1.2M", "3 Mio.", "5k". */
const SCALE: Record<string, { en: string; de: [string, string]; f?: boolean }> = {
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
const SCALE_RE = String.raw`(?:k|K|M|Mio\.?|Mrd\.?|bn|million|Million|Millionen|billion|Milliarden)`;
function scaled(x: Num, scale: string | undefined, lang: Lang): string {
  const s = scale ? SCALE[scale.replace(/\.$/, "")] : undefined;
  if (!s) return numWords(x, lang);
  if (lang === "en") return `${numWords(x, lang)} ${s.en}`;
  if (s.de[0] === "tausend") return `${numWords(x, lang)} tausend`;
  return `${isOne(x) ? "eine" : numWords(x, lang)} ${isOne(x) ? s.de[0] : s.de[1]}`;
}

/** Units after a number: [English one, English many, German one, German many, German gender of one]. */
const UNITS: Record<string, [string, string, string, string, ("m" | "f")?]> = {
  TB: ["terabyte", "terabytes", "Terabyte", "Terabyte"],
  GB: ["gigabyte", "gigabytes", "Gigabyte", "Gigabyte"],
  MB: ["megabyte", "megabytes", "Megabyte", "Megabyte"],
  kB: ["kilobyte", "kilobytes", "Kilobyte", "Kilobyte"],
  KB: ["kilobyte", "kilobytes", "Kilobyte", "Kilobyte"],
  GiB: ["gibibyte", "gibibytes", "Gibibyte", "Gibibyte"],
  MiB: ["mebibyte", "mebibytes", "Mebibyte", "Mebibyte"],
  Gbit: ["gigabit", "gigabits", "Gigabit", "Gigabit"],
  Mbit: ["megabit", "megabits", "Megabit", "Megabit"],
  Gbps: ["gigabit per second", "gigabits per second", "Gigabit pro Sekunde", "Gigabit pro Sekunde"],
  Mbps: ["megabit per second", "megabits per second", "Megabit pro Sekunde", "Megabit pro Sekunde"],
  GHz: ["gigahertz", "gigahertz", "Gigahertz", "Gigahertz"],
  MHz: ["megahertz", "megahertz", "Megahertz", "Megahertz"],
  kHz: ["kilohertz", "kilohertz", "Kilohertz", "Kilohertz"],
  Hz: ["hertz", "hertz", "Hertz", "Hertz"],
  ns: ["nanosecond", "nanoseconds", "Nanosekunde", "Nanosekunden", "f"],
  µs: ["microsecond", "microseconds", "Mikrosekunde", "Mikrosekunden", "f"],
  μs: ["microsecond", "microseconds", "Mikrosekunde", "Mikrosekunden", "f"],
  ms: ["millisecond", "milliseconds", "Millisekunde", "Millisekunden", "f"],
  s: ["second", "seconds", "Sekunde", "Sekunden", "f"],
  sec: ["second", "seconds", "Sekunde", "Sekunden", "f"],
  Sek: ["second", "seconds", "Sekunde", "Sekunden", "f"],
  min: ["minute", "minutes", "Minute", "Minuten", "f"],
  Min: ["minute", "minutes", "Minute", "Minuten", "f"],
  h: ["hour", "hours", "Stunde", "Stunden", "f"],
  Std: ["hour", "hours", "Stunde", "Stunden", "f"],
  km: ["kilometer", "kilometers", "Kilometer", "Kilometer", "m"],
  m: ["meter", "meters", "Meter", "Meter", "m"],
  cm: ["centimeter", "centimeters", "Zentimeter", "Zentimeter", "m"],
  mm: ["millimeter", "millimeters", "Millimeter", "Millimeter", "m"],
  kg: ["kilogram", "kilograms", "Kilogramm", "Kilogramm"],
  g: ["gram", "grams", "Gramm", "Gramm"],
  mg: ["milligram", "milligrams", "Milligramm", "Milligramm"],
  l: ["liter", "liters", "Liter", "Liter", "m"],
  L: ["liter", "liters", "Liter", "Liter", "m"],
  ml: ["milliliter", "milliliters", "Milliliter", "Milliliter", "m"],
  "km/h": ["kilometer per hour", "kilometers per hour", "Kilometer pro Stunde", "Kilometer pro Stunde", "m"],
  mph: ["mile per hour", "miles per hour", "Meile pro Stunde", "Meilen pro Stunde", "f"],
  "°C": ["degree Celsius", "degrees Celsius", "Grad Celsius", "Grad Celsius", "m"],
  "°F": ["degree Fahrenheit", "degrees Fahrenheit", "Grad Fahrenheit", "Grad Fahrenheit", "m"],
  "°": ["degree", "degrees", "Grad", "Grad", "m"],
  kWh: ["kilowatt hour", "kilowatt hours", "Kilowattstunde", "Kilowattstunden", "f"],
  kW: ["kilowatt", "kilowatts", "Kilowatt", "Kilowatt", "m"],
  W: ["watt", "watts", "Watt", "Watt", "m"],
  V: ["volt", "volts", "Volt", "Volt", "m"],
  mAh: ["milliamp hour", "milliamp hours", "Milliamperestunde", "Milliamperestunden", "f"],
  px: ["pixel", "pixels", "Pixel", "Pixel", "m"],
  fps: ["frame per second", "frames per second", "Bild pro Sekunde", "Bilder pro Sekunde"],
  dpi: ["dot per inch", "dots per inch", "Punkt pro Zoll", "Punkte pro Zoll", "m"],
  "%": ["percent", "percent", "Prozent", "Prozent"],
  "‰": ["per mille", "per mille", "Promille", "Promille"],
};
const UNIT_RE = Object.keys(UNITS)
  .sort((a, b) => b.length - a.length)
  .map((u) => u.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"))
  .join("|");
/** "per second" after a slash: tokens/s, €/Monat. */
const PER: Record<string, [string, string]> = {
  s: ["second", "Sekunde"],
  sec: ["second", "Sekunde"],
  h: ["hour", "Stunde"],
  min: ["minute", "Minute"],
  ms: ["millisecond", "Millisekunde"],
  d: ["day", "Tag"],
  day: ["day", "Tag"],
  Tag: ["day", "Tag"],
  week: ["week", "Woche"],
  Woche: ["week", "Woche"],
  month: ["month", "Monat"],
  mo: ["month", "Monat"],
  Monat: ["month", "Monat"],
  Mon: ["month", "Monat"],
  year: ["year", "Jahr"],
  yr: ["year", "Jahr"],
  Jahr: ["year", "Jahr"],
  Std: ["hour", "Stunde"],
  km: ["kilometer", "Kilometer"],
  kWh: ["kilowatt hour", "Kilowattstunde"],
  GB: ["gigabyte", "Gigabyte"],
  person: ["person", "Person"],
  Person: ["person", "Person"],
  Kopf: ["head", "Kopf"],
};

const ABBR: [RegExp, string, string][] = [
  [/e\.\s?g\./y, "for example", "zum Beispiel"],
  [/i\.\s?e\./y, "that is", "das heißt"],
  [/etc\./y, "et cetera", "et cetera"],
  [/vs\.?(?=\s)/y, "versus", "versus"],
  [/z\.\s?B\./y, "for example", "zum Beispiel"],
  [/d\.\s?h\./y, "that is", "das heißt"],
  [/u\.\s?a\./y, "among others", "unter anderem"],
  [/z\.\s?T\./y, "partly", "zum Teil"],
  [/usw\./y, "and so on", "und so weiter"],
  [/bzw\./y, "or", "beziehungsweise"],
  [/ca\./y, "about", "circa"],
  [/inkl\./y, "including", "inklusive"],
  [/incl\./y, "including", "including"],
  [/approx\./y, "approximately", "ungefähr"],
  [/evtl\./y, "possibly", "eventuell"],
  [/ggf\./y, "if need be", "gegebenenfalls"],
  [/vgl\./y, "compare", "vergleiche"],
  [/bzgl\./y, "regarding", "bezüglich"],
  [/Nr\.(?=\s?\d)/y, "number", "Nummer"],
  [/No\.(?=\s?\d)/y, "number", "Nummer"],
  [/Tel\.(?=\s?[:+\d])/y, "phone", "Telefon"],
  [/Tsd\./y, "thousand", "tausend"],
];
const ENDS_SENTENCE = /(?:etc|usw)\.$/;
const WEEKDAYS: Record<string, [string, string]> = {
  Mo: ["Monday", "Montag"],
  Mon: ["Monday", "Montag"],
  Di: ["Tuesday", "Dienstag"],
  Tue: ["Tuesday", "Dienstag"],
  Mi: ["Wednesday", "Mittwoch"],
  Wed: ["Wednesday", "Mittwoch"],
  Do: ["Thursday", "Donnerstag"],
  Thu: ["Thursday", "Donnerstag"],
  Fr: ["Friday", "Freitag"],
  Fri: ["Friday", "Freitag"],
  Sa: ["Saturday", "Samstag"],
  Sat: ["Saturday", "Samstag"],
  So: ["Sunday", "Sonntag"],
  Sun: ["Sunday", "Sonntag"],
};

/** File extensions said as a word; every other known one is spelled. */
const EXT_WORD = new Set([
  "zip",
  "lock",
  "log",
  "yaml",
  "toml",
  "env",
  "go",
  "rar",
  "tar",
  "wav",
  "ini",
  "gif",
  "jar",
  "vue",
  "svelte",
  "swift",
  "dart",
  "lua",
  "java",
  "png",
  "sass",
]);
const EXT =
  "tsx?|jsx?|mjs|cjs|json|md|mdx|txt|py|rs|go|java|kt|swift|c|cpp|h|hpp|cs|css|scss|sass|less|html?|xml|ya?ml|toml|ini|env|sh|ps1|bat|cmd|exe|dll|so|zip|tar|gz|rar|7z|pdf|png|jpe?g|gif|svg|webp|ico|mp3|mp4|wav|ogg|csv|tsv|xlsx?|docx?|pptx?|log|lock|sql|db|sqlite|onnx|wasm|vue|svelte|rb|php|lua|dart|jar|bin|iso|dmg|apk|ipa";
const FOLDER: Record<string, string> = {
  src: "source",
  tmp: "temp",
  lib: "lib",
  docs: "docs",
  node_modules: "node modules",
  pkg: "package",
  cfg: "config",
};
function fileWords(name: string, lang: Lang): string {
  const dot = lang === "de" ? "Punkt" : "dot";
  return name
    .split(".")
    .map((p, i, all) => {
      if (i === 0) return p.replace(/[_-]+/g, " ");
      const last = i === all.length - 1,
        ext = new RegExp(`^(?:${EXT})$`, "i").test(p);
      return `${dot} ${last && ext && !EXT_WORD.has(p.toLowerCase()) ? p.toUpperCase().split("").join(" ") : p.replace(/[_-]+/g, " ")}`;
    })
    .join(" ")
    .trim();
}

const FRACTIONS: Record<string, [string, string, string, string]> = {
  // [alone in English, after a whole number in English, alone in German, after a whole number in German]
  "½": ["one half", "and a half", "ein halb", "einhalb"],
  "¼": ["one quarter", "and a quarter", "ein Viertel", "einviertel"],
  "¾": ["three quarters", "and three quarters", "drei Viertel", "dreiviertel"],
  "⅓": ["one third", "and a third", "ein Drittel", "eindrittel"],
  "⅔": ["two thirds", "and two thirds", "zwei Drittel", "zweidrittel"],
  "⅛": ["one eighth", "and an eighth", "ein Achtel", "einachtel"],
  "⅕": ["one fifth", "and a fifth", "ein Fünftel", "einfünftel"],
  "⅒": ["one tenth", "and a tenth", "ein Zehntel", "einzehntel"],
};
const SLASH_FRACTION: Record<string, [string, string]> = {
  "1/2": ["one half", "ein halb"],
  "1/3": ["one third", "ein Drittel"],
  "2/3": ["two thirds", "zwei Drittel"],
  "1/4": ["one quarter", "ein Viertel"],
  "3/4": ["three quarters", "drei Viertel"],
  "1/8": ["one eighth", "ein Achtel"],
};

// ---- The rules ----------------------------------------------------------------------------------------------------

interface Ctx {
  lang: Lang;
  style: Lang;
  text: string;
}
type Rule = { re: RegExp; say: (m: RegExpExecArray, c: Ctx, at: number) => string | null };
const before = (c: Ctx, at: number, n = 40) => c.text.slice(Math.max(0, at - n), at);
const NUM = String.raw`\d[\d.,]*\d|\d`;
const NOT_AFTER = String.raw`(?<![\p{L}\d.,_/])`;
const SIGN = String.raw`(?:(?<=^|[\s(\[:=~])([+\-−]))?`;
/** The German ending of an ordinal by the word before it: "am dritten", "der dritte", "dritter Oktober". */
function deEnding(c: Ctx, at: number, bare: string): string {
  const w = /(\p{L}+)\s*$/u.exec(before(c, at))?.[1].toLowerCase() || "";
  if (/^(am|im|vom|zum|zur|beim|dem|den|des|bis|seit|ab|jeden|jedem|ihrem|seinem|deinem|meinem|einem|einen)$/.test(w))
    return "en";
  if (/^(der|die|das|jede|jeder|jedes|diese|dieser|dieses)$/.test(w)) return "e";
  return bare;
}
/** A date's words. `y`: the year's digits, or "". */
function dateWords(c: Ctx, at: number, d: number, m: number, y: string, monthWord?: string): string | null {
  if (d < 1 || d > 31 || m < 1 || m > 12) return null;
  const yy = y ? (y.length === 2 ? 2000 + +y : +y) : 0;
  if (c.lang === "de")
    return `${ordinal(d, "de", deEnding(c, at, "er"))} ${monthWord || MONTHS_DE[m - 1]}${y ? ` ${year(yy, "de")}` : ""}`;
  return `${monthWord || MONTHS_EN[m - 1]} ${ordinal(d, "en")}${y ? `, ${year(yy, "en")}` : ""}`;
}
/** Whether a four-digit number is a year here (see the top). */
function isYear(c: Ctx, at: number, len: number, n: number): boolean {
  if (n < 1000 || n > 2099) return false;
  const b = before(c, at),
    after = c.text.slice(at + len, at + len + 30);
  if (
    new RegExp(String.raw`^\s?(?:${UNIT_RE}|${SCALE_RE}|€|\$|£|EUR|USD|euros?|Euro|dollars?)(?![\p{L}])`, "u").test(
      after,
    )
  )
    return false;
  if (
    new RegExp(
      String.raw`(?:\b${MONTH_RE}\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?|\b\d{1,2}\.\s?(?:\d{1,2}\.\s?|${MONTH_RE}\s+)|\b(?:Q[1-4]|H[12]|FY|CY)\s+|\b(?:in|since|until|till|during|year|years|im|Jahr|Jahre|Jahres|Jahren|seit|Anfang|Ende|Mitte|summer|winter|spring|autumn|fall|Sommer|Winter|Frühjahr|Frühling|Herbst|early|late|mid|circa|anno)\s+|\d{4}\s?[–—-]\s?|\d{4}\/)$`,
      "iu",
    ).test(b)
  ) {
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
function numberSaid(x: Num, lang: Lang, unit?: string): string {
  if (!unit) return numWords(x, lang);
  const u = UNITS[unit];
  if (!u) return numWords(x, lang);
  const one = isOne(x);
  if (lang === "de") return `${numWords(x, "de", one ? u[4] || "m" : undefined)} ${one ? u[2] : u[3]}`;
  return `${numWords(x, "en")} ${one ? u[0] : u[1]}`;
}
const PHONE_WORDS =
  /\b(?:call|phone|tel|telephone|fax|mobile|cell|number|ruf|rufe|anrufen|telefon|telefonnummer|nummer|handy|mobil|unter|whatsapp)\b\.?:?\s*(?:\p{L}+\s+){0,2}$/iu;

const RULES: Rule[] = [
  // Abbreviations: "e.g.", "z. B.", "usw.", "Nr." …
  ...ABBR.map(([re, en, de]): Rule => ({
    re: new RegExp(String.raw`(?<![\p{L}])(?:${re.source})(?![\p{L}])`, "uy"),
    say: (m, c, at) => {
      const w = c.lang === "de" ? de : en;
      // (The end of a sentence too: its stop stays.)
      return ENDS_SENTENCE.test(m[0]) && /^\s*(?:$|[A-ZÄÖÜ])/.test(c.text.slice(at + m[0].length)) ? `${w}.` : w;
    },
  })),
  // Weekday ranges: "Mo–So", "Mon-Fri".
  {
    re: /(?<![\p{L}])(Mo|Mon|Di|Tue|Mi|Wed|Do|Thu|Fr|Fri|Sa|Sat|So|Sun)\.?\s?[–—-]\s?(Mo|Mon|Di|Tue|Mi|Wed|Do|Thu|Fr|Fri|Sa|Sat|So|Sun)\.?(?![\p{L}])/uy,
    say: (m, c) => {
      const k = c.lang === "de" ? 1 : 0;
      return `${WEEKDAYS[m[1]][k]} ${c.lang === "de" ? "bis" : "to"} ${WEEKDAYS[m[2]][k]}`;
    },
  },
  // Paths and file names: "src/voice/speak.ts" → "speak dot T S in source voice".
  {
    re: new RegExp(
      String.raw`(?<![\p{L}\d.:/\\@-])(?:[A-Za-z]:[\/\\]|\.{1,2}[\/\\]|~[\/\\]|[\/\\])?(?:[\w.-]+[\/\\])+[\w-]*(?:\.[\w-]+)*(?![\w\/\\]|\.\w)`,
      "uy",
    ),
    say: (m, c) => {
      const parts = m[0].split(/[\/\\]+/).filter((p) => p && p !== "." && p !== ".." && p !== "~"),
        last = parts[parts.length - 1] || "";
      const file = new RegExp(String.raw`\.(?:${EXT})$`, "i").test(last);
      if (!file && parts.length < 3) return null;
      if (parts.some((p) => /^\d+$/.test(p))) return null;
      const folders = (file ? parts.slice(0, -1) : parts).map(
        (p) => FOLDER[p] || p.replace(/:$/, "").replace(/[_-]+/g, " "),
      );
      if (!file) return folders.join(" ");
      return `${fileWords(last, c.lang)} in ${folders.join(" ")}`;
    },
  },
  {
    re: new RegExp(String.raw`(?<![\p{L}\d.\/\\@-])[\p{L}\w-]+(?:\.[\w-]+)*\.(?:${EXT})(?!\w|\.\w)`, "uy"),
    say: (m, c) => fileWords(m[0], c.lang),
  },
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
/** A number alone, as plain words (for "3x", "1920x1080"). */
function plainNum(raw: string, c: Ctx): string {
  const x = parseNum(raw, c.style, false);
  return x ? numWords(x, c.lang) : digitByDigit(raw, c.lang);
}
function timeWords(h: number, mi: number, sec: number | undefined, ap: string, lang: Lang): string {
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
function money(sg: string | undefined, raw: string, scale: string | undefined, cur: string, c: Ctx): string | null {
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

// ---- The scan -----------------------------------------------------------------------------------------------------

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
