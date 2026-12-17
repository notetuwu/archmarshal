// The rules for abbreviations, weekday ranges and paths (the first ones tried).
import { ABBR, ENDS_SENTENCE, EXT, FOLDER, WEEKDAYS, fileWords } from "./text-words";
import type { Rule } from "./context";

/** A known file extension at a name's end. */
const FILE_EXT = new RegExp(String.raw`\.(?:${EXT})$`, "i");

export const TEXT_RULES: Rule[] = [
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
  // Paths and file names: "src/voice/speak/" → "speak dot T S in source voice".
  {
    re: new RegExp(
      String.raw`(?<![\p{L}\d.:/\\@-])(?:[A-Za-z]:[\/\\]|\.{1,2}[\/\\]|~[\/\\]|[\/\\])?(?:[\w.-]+[\/\\])+[\w-]*(?:\.[\w-]+)*(?![\w\/\\]|\.\w)`,
      "uy",
    ),
    say: (m, c) => {
      const parts = m[0].split(/[\/\\]+/).filter((p) => p && p !== "." && p !== ".." && p !== "~"),
        last = parts[parts.length - 1] || "";
      const file = FILE_EXT.test(last);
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
];
