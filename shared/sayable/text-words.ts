// Words for abbreviations, weekdays, file names and fractions.
import type { Lang } from "./lang";
export const ABBR: [RegExp, string, string][] = [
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
export const ENDS_SENTENCE = /(?:etc|usw)\.$/;
export const WEEKDAYS: Record<string, [string, string]> = {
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
export const EXT_WORD = new Set([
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
export const EXT =
  "tsx?|jsx?|mjs|cjs|json|md|mdx|txt|py|rs|go|java|kt|swift|c|cpp|h|hpp|cs|css|scss|sass|less|html?|xml|ya?ml|toml|ini|env|sh|ps1|bat|cmd|exe|dll|so|zip|tar|gz|rar|7z|pdf|png|jpe?g|gif|svg|webp|ico|mp3|mp4|wav|ogg|csv|tsv|xlsx?|docx?|pptx?|log|lock|sql|db|sqlite|onnx|wasm|vue|svelte|rb|php|lua|dart|jar|bin|iso|dmg|apk|ipa";
export const FOLDER: Record<string, string> = {
  src: "source",
  tmp: "temp",
  lib: "lib",
  docs: "docs",
  node_modules: "node modules",
  pkg: "package",
  cfg: "config",
};
/** A known file extension, alone. */
const EXT_ONLY = new RegExp(`^(?:${EXT})$`, "i");
export function fileWords(name: string, lang: Lang): string {
  const dot = lang === "de" ? "Punkt" : "dot";
  return name
    .split(".")
    .map((p, i, all) => {
      if (i === 0) return p.replace(/[_-]+/g, " ");
      const last = i === all.length - 1,
        ext = EXT_ONLY.test(p);
      return `${dot} ${last && ext && !EXT_WORD.has(p.toLowerCase()) ? p.toUpperCase().split("").join(" ") : p.replace(/[_-]+/g, " ")}`;
    })
    .join(" ")
    .trim();
}

export const FRACTIONS: Record<string, [string, string, string, string]> = {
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
export const SLASH_FRACTION: Record<string, [string, string]> = {
  "1/2": ["one half", "ein halb"],
  "1/3": ["one third", "ein Drittel"],
  "2/3": ["two thirds", "zwei Drittel"],
  "1/4": ["one quarter", "ein Viertel"],
  "3/4": ["three quarters", "drei Viertel"],
  "1/8": ["one eighth", "ein Achtel"],
};
