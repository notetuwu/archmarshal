// convert(): a pasted object in, the type that describes it out. Keeps the last read and shape, so another
// language or option doesn't read a big paste again.
import { read } from "./read";
import { shapeOf, type Ty } from "./shape";
import { DEFAULTS, LANGS, type Options, type Result } from "./options";
import { ReadError } from "./read-scan";
import { pascal, startable } from "./words";
import { nameAll } from "./name-all";
import { jsdoc, jsonSchema, typescript, zod } from "./write-ts";
import { python } from "./write-python";
import { go } from "./write-go";
import { rust } from "./write-rust";
import { csharp } from "./write-csharp";
import { java } from "./write-java";
import { kotlin } from "./write-kotlin";
import { swift } from "./write-swift";
import { php } from "./write-php";

let last: { text: string; got: NonNullable<ReturnType<typeof read>>; formats: boolean; shape: Ty } | null = null;

/** The type for a pasted object, or what couldn't be read and where (line and column from 1; `pos` from 0). */
export function convert(text: string, options: Partial<Options> = {}): Result {
  const o: Options = { ...DEFAULTS, ...options };
  const lang = LANGS.find((l) => l.id === o.lang) || LANGS[0];
  const formats = o.formats && lang.uses.includes("formats");
  let got: ReturnType<typeof read>;
  try {
    got = last && last.text === text ? last.got : read(text);
  } catch (e) {
    if (!(e instanceof ReadError)) throw e;
    const before = text.slice(0, e.pos);
    return {
      ok: false,
      message: e.message,
      pos: e.pos,
      line: before.split("\n").length,
      col: e.pos - before.lastIndexOf("\n"),
    };
  }
  if (!got) return { ok: false, empty: true, message: "", pos: 0, line: 1, col: 1 };
  const suggested = startable(pascal(got.held), "T", "Root");
  // (The shape is kept for the same text, so another language, name or option doesn't read a big paste again. Naming
  // writes into it, but names every object afresh each time.)
  if (!last || last.text !== text || last.formats !== formats)
    last = { text, got, formats, shape: shapeOf(got.node, formats) };
  const named = nameAll(last.shape, o.name.trim() || suggested);
  const code = ((): string => {
    switch (lang.id) {
      case "ts-interface":
        return typescript(named, o, "interface");
      case "ts-type":
        return typescript(named, o, "type");
      case "zod":
        return zod(named, o);
      case "jsdoc":
        return jsdoc(named, o);
      case "json-schema":
        return jsonSchema(named, o);
      case "py-typeddict":
        return python(named, o, "typeddict");
      case "py-dataclass":
        return python(named, o, "dataclass");
      case "pydantic":
        return python(named, o, "pydantic");
      case "go":
        return go(named, o);
      case "rust":
        return rust(named, o);
      case "cs-class":
        return csharp(named, o, "class");
      case "cs-record":
        return csharp(named, o, "record");
      case "java":
        return java(named, o);
      case "kotlin":
        return kotlin(named, o);
      case "swift":
        return swift(named, o);
      case "php":
        return php(named, o);
    }
  })();
  return { ok: true, code, hl: lang.hl, types: named.decls.length, suggested };
}
