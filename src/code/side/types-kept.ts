// The Types tab's remembered choices (the language and the options, kept in files.ts) and its tick boxes.
import { kept } from "../files";
import { DEFAULTS, LANGS, type LangId, type OptionKey, type Options } from "./types-convert";

export type Kept = Pick<Options, "lang" | "missing" | "readonly" | "exported" | "formats">;
export const KEY = "code-types";
export function remembered(): Kept {
  const k = kept.get<Partial<Kept>>(KEY, {});
  return {
    lang: LANGS.some((l) => l.id === k.lang) ? (k.lang as LangId) : DEFAULTS.lang,
    missing: k.missing === "nullable" ? "nullable" : "optional",
    readonly: typeof k.readonly === "boolean" ? k.readonly : DEFAULTS.readonly,
    exported: typeof k.exported === "boolean" ? k.exported : DEFAULTS.exported,
    formats: typeof k.formats === "boolean" ? k.formats : DEFAULTS.formats,
  };
}

/** The options, as tick boxes: what each says, and what it means (the tooltip); keys of the codeTools texts. */
export const OPTIONS: { key: OptionKey; label: string; title: string }[] = [
  { key: "missing", label: "types.option.missing", title: "types.option.missingTip" },
  { key: "readonly", label: "types.option.readonly", title: "types.option.readonlyTip" },
  { key: "exported", label: "types.option.exported", title: "types.option.exportedTip" },
  { key: "formats", label: "types.option.formats", title: "types.option.formatsTip" },
];
