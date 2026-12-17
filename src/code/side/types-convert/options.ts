// The type maker's choices: the sixteen languages (LANGS), the options and their defaults, and what convert() gives back.

export type LangId =
  | "ts-interface"
  | "ts-type"
  | "zod"
  | "jsdoc"
  | "json-schema"
  | "py-typeddict"
  | "py-dataclass"
  | "pydantic"
  | "go"
  | "rust"
  | "cs-class"
  | "cs-record"
  | "java"
  | "kotlin"
  | "swift"
  | "php";
export type OptionKey = "missing" | "readonly" | "exported" | "formats";

export interface Options {
  lang: LangId;
  /** The root type's name. Empty: the name of what the object was assigned to (`const user = {…}` gives User), or
   *  Root when it was pasted bare. */
  name: string;
  /** How a key that some elements of a list don't have is written: left out (`x?: T`), or there and null. */
  missing: "optional" | "nullable";
  /** Fields that can't be set again, where the language has a word for it. */
  readonly: boolean;
  /** Seen from other files (export, pub, public). */
  exported: boolean;
  /** Notice dates, times and UUIDs in text, where the language has a type for them. */
  formats: boolean;
}
export const DEFAULTS: Options = {
  lang: "ts-interface",
  name: "",
  missing: "optional",
  readonly: false,
  exported: true,
  formats: true,
};

/** The languages, in the menu's order. `hl`: the highlighter's name for the result; `uses`: the options that change
 *  anything in this language (the others aren't offered). */
export const LANGS: { id: LangId; name: string; group: string; hl: string; uses: OptionKey[] }[] = [
  {
    id: "ts-interface",
    name: "TypeScript interface",
    group: "types.group.ts",
    hl: "typescript",
    uses: ["missing", "readonly", "exported"],
  },
  {
    id: "ts-type",
    name: "TypeScript type",
    group: "types.group.ts",
    hl: "typescript",
    uses: ["missing", "readonly", "exported"],
  },
  {
    id: "zod",
    name: "Zod schema",
    group: "types.group.ts",
    hl: "typescript",
    uses: ["missing", "readonly", "exported", "formats"],
  },
  { id: "jsdoc", name: "JSDoc typedef", group: "types.group.ts", hl: "javascript", uses: ["missing"] },
  { id: "json-schema", name: "JSON Schema", group: "types.group.ts", hl: "json", uses: ["missing", "formats"] },
  {
    id: "py-typeddict",
    name: "Python TypedDict",
    group: "types.group.python",
    hl: "python",
    uses: ["missing", "readonly"],
  },
  {
    id: "py-dataclass",
    name: "Python dataclass",
    group: "types.group.python",
    hl: "python",
    uses: ["missing", "readonly", "formats"],
  },
  {
    id: "pydantic",
    name: "Pydantic model",
    group: "types.group.python",
    hl: "python",
    uses: ["missing", "readonly", "formats"],
  },
  { id: "go", name: "Go struct", group: "types.group.other", hl: "go", uses: ["missing", "exported", "formats"] },
  {
    id: "rust",
    name: "Rust struct (serde)",
    group: "types.group.other",
    hl: "rust",
    uses: ["missing", "exported", "formats"],
  },
  {
    id: "cs-class",
    name: "C# class",
    group: "types.group.other",
    hl: "csharp",
    uses: ["missing", "readonly", "exported", "formats"],
  },
  {
    id: "cs-record",
    name: "C# record",
    group: "types.group.other",
    hl: "csharp",
    uses: ["missing", "exported", "formats"],
  },
  { id: "java", name: "Java record", group: "types.group.other", hl: "java", uses: ["exported", "formats"] },
  {
    id: "kotlin",
    name: "Kotlin data class",
    group: "types.group.other",
    hl: "kotlin",
    uses: ["missing", "readonly", "exported", "formats"],
  },
  {
    id: "swift",
    name: "Swift Codable struct",
    group: "types.group.other",
    hl: "swift",
    uses: ["readonly", "exported", "formats"],
  },
  { id: "php", name: "PHP class", group: "types.group.other", hl: "php", uses: ["missing", "readonly", "formats"] },
];

export type Result =
  | {
      ok: true;
      code: string;
      hl: string;
      /** How many named types were written. */ types: number;
      /** The name the root type gets when none is asked for. */ suggested: string;
    }
  | {
      ok: false;
      /** Nothing was pasted (not a mistake). */ empty?: boolean;
      message: string;
      line: number;
      col: number;
      pos: number;
    };
