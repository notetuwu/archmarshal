// A type from an object: reads a pasted object (JSON, or a JavaScript object literal read leniently) and writes the
// type that describes it, in one of sixteen forms (LANGS). No React and nothing of the page in here: text in, text
// out, so it can be tried with a script. Three steps: read() makes values with their places, shapeOf() works out
// what each value is (lists merge their elements, a key missing in some is optional, mixed values become a union),
// and one writer per language turns the named shapes into code.
import i18n from "i18next";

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

// ---------------------------------------------------------------------------------------------------------------
// Reading

type Node =
  | { k: "null" | "undef" }
  | { k: "bool" }
  | { k: "num"; v: number; int: boolean }
  | { k: "str"; v: string; when?: boolean }
  | { k: "arr"; items: Node[] }
  | { k: "obj"; entries: [string, Node][] };

class ReadError extends Error {
  constructor(
    message: string,
    public pos: number,
  ) {
    super(message);
  }
}

const IDENT = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
const NUMBER =
  /[+-]?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)n?/y;
/** What may stand before the object when it was copied out of code: `const x: T =`, `export default`, `x =`, `return`. */
const LEAD =
  /(?:export\s+default\s+|module\.exports\s*=\s*|(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*(?::(?:=>|[^=])+?)?=(?![=>])\s*|return\s+|[\w$.]+\s*=(?![=>])\s*)/y;
const TAIL = /(?:\s*(?:as\s+const|satisfies\s+[\w$.<>[\]]+))*\s*;?/y;

/** The values in a text, or null when there's nothing in it but space and comments. `held`: the name of what the
 *  value was assigned to, when the text says (`const user = …`). */
function read(src: string): { node: Node; held: string } | null {
  let i = 0,
    depth = 0;
  const fail = (message: string, at = i): never => {
    throw new ReadError(message, Math.min(at, src.length));
  };
  // (What stands there: a whole word when it's one, so it can be found by eye: there is "tags", not there is "t".)
  const found = () => {
    if (i >= src.length) return i18n.t("codeTools:types.found.end");
    if (src[i] === "\n" || src[i] === "\r") return i18n.t("codeTools:types.found.lineBreak");
    const word = /[\p{L}\p{N}_$]+/uy;
    word.lastIndex = i;
    const w = word.exec(src)?.[0] || src[i];
    return i18n.t("codeTools:types.found.word", { word: w.length > 24 ? `${w.slice(0, 24)}…` : w });
  };
  const space = () => {
    for (;;) {
      const c = src[i];
      if (c === "/" && src[i + 1] === "/") {
        const e = src.indexOf("\n", i);
        i = e < 0 ? src.length : e;
      } else if (c === "/" && src[i + 1] === "*") {
        const e = src.indexOf("*/", i + 2);
        if (e < 0) fail(i18n.t("codeTools:types.error.comment"));
        i = e + 2;
      } else if (c === " " || c === "\n" || c === "\t" || c === "\r" || (c !== undefined && /\s/.test(c))) i++;
      else return;
    }
  };
  const lineOf = (pos: number) => src.slice(0, pos).split("\n").length;
  const at = (re: RegExp): string | null => {
    re.lastIndex = i;
    const m = re.exec(src);
    return m && m.index === i ? m[0] : null;
  };

  const text = (): string => {
    const q = src[i],
      start = i;
    let out = "";
    i++;
    for (;;) {
      const c = src[i];
      if (c === undefined || (c === "\n" && q !== "`")) fail(i18n.t("codeTools:types.error.text", { quote: q }), start);
      if (c === q) {
        i++;
        return out;
      }
      if (c !== "\\") {
        // (A run of plain characters is taken at once: a big paste is mostly these.)
        let j = i + 1;
        while (j < src.length) {
          const d = src[j];
          if (d === q || d === "\\" || d === "\n") break;
          j++;
        }
        out += src.slice(i, j);
        i = j;
        continue;
      }
      const e = src[i + 1];
      i += 2;
      if (e === "n") out += "\n";
      else if (e === "t") out += "\t";
      else if (e === "r") out += "\r";
      else if (e === "b") out += "\b";
      else if (e === "f") out += "\f";
      else if (e === "v") out += "\v";
      else if (e === "0") out += "\0";
      else if (e === "\n") {
        /* a line carried on */
      } else if (e === "\r") {
        if (src[i] === "\n") i++;
      } else if (e === "x" || e === "u") {
        const m =
          e === "x"
            ? /^[0-9a-fA-F]{2}/.exec(src.slice(i, i + 2))
            : src[i] === "{"
              ? /^\{([0-9a-fA-F]{1,6})\}/.exec(src.slice(i, i + 8))
              : /^[0-9a-fA-F]{4}/.exec(src.slice(i, i + 4));
        if (!m) fail(i18n.t("codeTools:types.error.escape", { escape: `\\${e}` }), i - 2);
        else {
          try {
            out += String.fromCodePoint(parseInt(m[1] ?? m[0], 16));
          } catch {
            fail(i18n.t("codeTools:types.error.character"), i - 2);
          }
          i += m[0].length;
        }
      } else if (e === undefined) fail(i18n.t("codeTools:types.error.text", { quote: q }), start);
      else out += e;
    }
  };

  const value = (): Node => {
    space();
    const c = src[i];
    if (c === undefined) fail(i18n.t("codeTools:types.error.valueMissing"));
    if (c === "{" || c === "[") {
      if (++depth > 200) fail(i18n.t("codeTools:types.error.deep"));
      const node = c === "{" ? object() : list();
      depth--;
      return node;
    }
    if (c === "(") {
      // A value in brackets is that value; several, or one with a comma after it, are a list (Python's tuple).
      const open = i,
        items: Node[] = [];
      if (at(/\([^()]*\)\s*=>/y)) fail(i18n.t("codeTools:types.error.function"));
      let commas = 0;
      if (++depth > 200) fail(i18n.t("codeTools:types.error.deep"));
      i++;
      for (;;) {
        space();
        if (src[i] === ")") {
          i++;
          break;
        }
        if (i >= src.length) fail(i18n.t("codeTools:types.error.paren"), open);
        items.push(value());
        space();
        if (src[i] === ",") {
          i++;
          commas++;
        } else if (src[i] !== ")") {
          if (i >= src.length) fail(i18n.t("codeTools:types.error.paren"), open);
          fail(`${i18n.t("codeTools:types.error.afterParen")} ${found()}`);
        }
      }
      depth--;
      if (at(/\s*=>/y)) fail(i18n.t("codeTools:types.error.function"), open);
      if (items.length === 1 && !commas) return items[0];
      if (!items.length && !commas && depth === 0) fail(i18n.t("codeTools:types.error.emptyParens"), open);
      return { k: "arr", items };
    }
    if (c === '"' || c === "'" || c === "`") return { k: "str", v: text() };
    const num = at(NUMBER);
    if (num) {
      i += num.length;
      const plain = num.replace(/_/g, "").replace(/n$/, "");
      // (Number() doesn't take a sign in front of 0x, so the sign is put on afterwards.)
      const v = (plain[0] === "-" ? -1 : 1) * Number(plain.replace(/^[+-]/, ""));
      if (Number.isNaN(v)) fail(i18n.t("codeTools:types.error.number", { value: num }), i - num.length);
      return { k: "num", v, int: Number.isInteger(v) && !/[.eE]/.test(/^[+-]?0[xX]/.test(plain) ? "" : plain) };
    }
    if ((c === "-" || c === "+") && src.startsWith("Infinity", i + 1)) {
      i += 9;
      return { k: "num", v: Infinity, int: false };
    }
    const word = at(IDENT);
    if (word) {
      const start = i;
      i += word.length;
      switch (word) {
        case "true":
        case "false":
        case "True":
        case "False":
          return { k: "bool" };
        case "null":
        case "None":
        case "nil":
          return { k: "null" };
        case "undefined":
          return { k: "undef" };
        case "function":
        case "async":
          return fail(i18n.t("codeTools:types.error.function"), start);
        case "NaN":
        case "Infinity":
          return { k: "num", v: NaN, int: false };
        case "new": {
          // (`new Date(…)` is a time; nothing else that's made with `new` has a shape that can be read.)
          const m = at(/\s+Date\s*\(/y);
          if (!m) fail(i18n.t("codeTools:types.error.new"), start);
          else i += m.length;
          let open = 1;
          while (open && i < src.length) {
            const ch = src[i];
            if (ch === '"' || ch === "'" || ch === "`") {
              text();
              continue;
            }
            if (ch === "(") open++;
            else if (ch === ")") open--;
            i++;
          }
          if (open) fail(i18n.t("codeTools:types.error.date"), start);
          return { k: "str", v: "", when: true };
        }
        default:
          return fail(i18n.t("codeTools:types.error.name", { name: word }), start);
      }
    }
    return fail(`${i18n.t("codeTools:types.error.valueStart")} ${found()}`);
  };

  const list = (): Node => {
    const items: Node[] = [],
      start = i;
    i++;
    for (;;) {
      space();
      if (src[i] === "]") {
        i++;
        return { k: "arr", items };
      }
      if (i >= src.length) fail(i18n.t("codeTools:types.error.list"), start);
      if (src[i] === "}" || src[i] === ")")
        fail(i18n.t("codeTools:types.error.listOpen", { char: src[i], line: lineOf(start) }));
      if (src.startsWith("...", i)) fail(i18n.t("codeTools:types.error.spreadList"));
      items.push(value());
      space();
      if (src[i] === ",") i++;
      else if (src[i] !== "]") {
        if (i >= src.length) fail(i18n.t("codeTools:types.error.list"), start);
        if (src[i] === "}" || src[i] === ")")
          fail(i18n.t("codeTools:types.error.listOpen", { char: src[i], line: lineOf(start) }));
        fail(`${i18n.t("codeTools:types.error.afterItem")} ${found()}`);
      }
    }
  };

  /** `bare`: keys and values with no { } around them (a few lines copied out of an object), up to the text's end. */
  const object = (bare = false): Node => {
    const entries = new Map<string, Node>(),
      start = i;
    if (!bare) i++;
    for (;;) {
      space();
      const c = src[i];
      if (bare && c === undefined) return { k: "obj", entries: [...entries] };
      if (bare && c === "}") fail(i18n.t("codeTools:types.error.strayBrace"));
      if (c === "}") {
        i++;
        return { k: "obj", entries: [...entries] };
      }
      if (c === undefined) fail(i18n.t("codeTools:types.error.object"), start);
      if (!bare && (c === "]" || c === ")"))
        fail(i18n.t("codeTools:types.error.objectOpen", { char: c, line: lineOf(start) }));
      let key = "";
      const keyAt = i;
      if (c === '"' || c === "'" || c === "`") key = text();
      else if (src.startsWith("...", i)) fail(i18n.t("codeTools:types.error.spreadObject"));
      else if (c === "[") fail(i18n.t("codeTools:types.error.computedKey"));
      else {
        const word = at(IDENT) || at(/\d[\w.]*/y);
        if (!word) fail(`${i18n.t("codeTools:types.error.keyStart")} ${found()}`);
        else {
          key = word;
          i += word.length;
        }
      }
      space();
      if (src[i] !== ":") {
        if (src[i] === "," || src[i] === "}") fail(i18n.t("codeTools:types.error.keyNoValue", { key }), keyAt);
        if (src[i] === "(") fail(i18n.t("codeTools:types.error.function"), keyAt);
        fail(`${i18n.t("codeTools:types.error.colon", { key })} ${found()}`);
      }
      i++;
      entries.set(key, value());
      space();
      if (src[i] === ",") i++;
      else if (bare) {
        if (i < src.length && src[i] !== "}") fail(`${i18n.t("codeTools:types.error.comma")} ${found()}`);
      } else if (src[i] !== "}") {
        if (i >= src.length) fail(i18n.t("codeTools:types.error.object"), start);
        if (src[i] === "]" || src[i] === ")")
          fail(i18n.t("codeTools:types.error.objectOpen", { char: src[i], line: lineOf(start) }));
        fail(`${i18n.t("codeTools:types.error.afterEntry")} ${found()}`);
      }
    }
  };

  space();
  if (i >= src.length) return null;
  const lead = at(LEAD);
  if (lead) i += lead.length;
  space();
  /** Whether a key and a colon come next (a few lines copied out of an object, without its braces). */
  const pairNext = (): boolean => {
    const from = i;
    try {
      const c = src[i];
      if (c === '"' || c === "'") text();
      else {
        const word = at(IDENT);
        if (!word) return false;
        i += word.length;
      }
      space();
      return src[i] === ":";
    } catch {
      return false;
    } finally {
      i = from;
    }
  };
  let node: Node;
  if (!lead && pairNext()) node = object(true);
  else {
    node = value();
    // Objects one after another, with or without commas between them (lines of a log, rows copied out of a list),
    // are read as a list of them. One comma after the only value is let through.
    const kind = node.k,
      open = kind === "obj" ? "{" : "[",
      all = [node];
    for (;;) {
      i += (at(TAIL) || "").length;
      space();
      if (src[i] === ",") {
        const save = i;
        i++;
        space();
        if (i >= src.length || ((kind === "obj" || kind === "arr") && src[i] === open)) continue;
        i = save;
      }
      if ((kind !== "obj" && kind !== "arr") || src[i] !== open) break;
      all.push(value());
    }
    if (all.length > 1) node = { k: "arr", items: all };
  }
  i += (at(TAIL) || "").length;
  space();
  if (i < src.length) fail(`${i18n.t("codeTools:types.error.trailing")} ${found()}`);
  const held = lead ? (/(?:const|let|var)\s+([\w$]+)/.exec(lead) || /([\w$]+)\s*=\s*$/.exec(lead) || [])[1] || "" : "";
  return { node, held: held === "exports" ? "" : held };
}

// ---------------------------------------------------------------------------------------------------------------
// Shapes

type PrimKind = "bool" | "int" | "long" | "float" | "str" | "date" | "datetime" | "uuid";
type Alt =
  | { k: PrimKind; /** A time without a time zone was seen. */ local?: boolean }
  | { k: "arr"; of: Ty }
  | { k: "obj"; fields: Map<string, { ty: Ty; missing: boolean }>; name: string };
/** What a value can be: any of `alts` (none: nothing is known), or null, or not there at all (undefined). */
interface Ty {
  null: boolean;
  undef: boolean;
  alts: Alt[];
}

const NUMS: PrimKind[] = ["int", "long", "float"],
  TEXTS: PrimKind[] = ["str", "date", "datetime", "uuid"];
const isNum = (k: string) => NUMS.includes(k as PrimKind);
const DATE = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
const DATETIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const nothing = (): Ty => ({ null: false, undef: false, alts: [] });

function shapeOf(n: Node, formats: boolean): Ty {
  const one = (a: Alt): Ty => ({ null: false, undef: false, alts: [a] });
  switch (n.k) {
    case "null":
      return { ...nothing(), null: true };
    case "undef":
      return { ...nothing(), undef: true };
    case "bool":
      return one({ k: "bool" });
    case "num":
      return one({ k: !n.int ? "float" : Math.abs(n.v) > 2147483647 ? "long" : "int" });
    case "str": {
      if (n.when) return one({ k: formats ? "datetime" : "str" });
      if (formats) {
        if (DATE.test(n.v)) return one({ k: "date" });
        const m = DATETIME.exec(n.v);
        if (m) return one({ k: "datetime", local: !m[1] });
        if (UUID.test(n.v)) return one({ k: "uuid" });
      }
      return one({ k: "str" });
    }
    case "arr": {
      const of = n.items.map((x) => shapeOf(x, formats)).reduce(merge, nothing());
      // (A hole in a list is a null there: a list has no "not there".)
      return one({ k: "arr", of: { ...of, null: of.null || of.undef, undef: false } });
    }
    case "obj":
      return one({
        k: "obj",
        name: "",
        fields: new Map(n.entries.map(([key, v]) => [key, { ty: shapeOf(v, formats), missing: false }])),
      });
  }
}

/** What fits both, put into `a` (which is changed, and returned; `b` is used up: both are fresh from shapeOf, so
 *  nothing else holds them). Numbers widen (an integer and a float are a float), a date and other text are text, two
 *  objects become one with every key of either (a key only one has is `missing`), two lists a list of what fits both. */
function merge(a: Ty, b: Ty): Ty {
  const alts = a.alts;
  for (const y of b.alts) {
    const at = alts.findIndex(
      (x) =>
        x.k === y.k ||
        (isNum(x.k) && isNum(y.k)) ||
        (TEXTS.includes(x.k as PrimKind) && TEXTS.includes(y.k as PrimKind)),
    );
    const x = alts[at];
    if (!x) alts.push(y);
    else if (x.k === "arr" && y.k === "arr") merge(x.of, y.of);
    else if (x.k === "obj" && y.k === "obj") {
      for (const [key, f] of x.fields) {
        const g = y.fields.get(key);
        if (g) {
          merge(f.ty, g.ty);
          f.missing ||= g.missing;
        } else f.missing = true;
      }
      for (const [key, g] of y.fields) if (!x.fields.has(key)) x.fields.set(key, { ty: g.ty, missing: true });
    } else if (isNum(x.k))
      alts[at] = { k: NUMS[Math.max(NUMS.indexOf(x.k as PrimKind), NUMS.indexOf(y.k as PrimKind))] };
    else if (x.k !== y.k) alts[at] = { k: "str" };
    else if (x.k === "datetime") alts[at] = { k: "datetime", local: !!(x.local || (y as { local?: boolean }).local) };
  }
  a.null ||= b.null;
  a.undef ||= b.undef;
  return a;
}

/** A shape as text, the same for the same shape (names aside): tells whether two objects can share a type. */
function sig(ty: Ty): string {
  const alt = (a: Alt): string =>
    a.k === "arr"
      ? `[${sig(a.of)}]`
      : a.k === "obj"
        ? `{${[...a.fields]
            .map(([k, f]) => `${JSON.stringify(k)}${f.missing ? "?" : ""}:${sig(f.ty)}`)
            .sort()
            .join(",")}}`
        : a.k === "datetime" && a.local
          ? "localtime"
          : a.k;
  return `${ty.alts.map(alt).sort().join("|")}${ty.null ? "|null" : ""}${ty.undef ? "|undef" : ""}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Names

/** A key's words, in small letters: "user_id", "userId", "User-ID" → user, id. */
export function wordsOf(key: string): string[] {
  return key
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .replace(/(\p{Lu}+)(\p{Lu}\p{Ll})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
const pascal = (key: string) => wordsOf(key).map(cap).join("");
const camel = (key: string) =>
  wordsOf(key)
    .map((w, i) => (i ? cap(w) : w))
    .join("");
const snake = (key: string) => wordsOf(key).join("_");
const plainIdent = (s: string) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(s);
/** A name that may not start with a digit and may not be empty. */
const startable = (name: string, lead: string, fallback: string) =>
  !name ? fallback : /^\p{N}/u.test(name) ? lead + name : name;

const SINGULAR: Record<string, string> = {
  people: "person",
  children: "child",
  men: "man",
  women: "woman",
  feet: "foot",
  teeth: "tooth",
  mice: "mouse",
  geese: "goose",
  indices: "index",
  matrices: "matrix",
  vertices: "vertex",
  criteria: "criterion",
  media: "medium",
};
/** One of them: "addresses" → "address", "categories" → "category". The word itself when it isn't a plural. */
export function singular(w: string): string {
  const low = w.toLowerCase();
  if (SINGULAR[low]) return SINGULAR[low];
  if (low.length < 3) return w;
  if (/ies$/.test(low) && low.length > 4) return w.slice(0, -3) + "y";
  if (/(ss|ch|sh|x|zz)es$/.test(low)) return w.slice(0, -2);
  if (/[^aeo]uses$/.test(low)) return w.slice(0, -2);
  if (/(ss|us|is|ews|series|species)$/.test(low)) return w;
  if (/s$/.test(low)) return w.slice(0, -1);
  return w;
}
/** A type's name for the elements of the list under a key: "line_items" → LineItem; "data" → DataItem. */
function elementName(hint: string): string {
  const ws = wordsOf(hint);
  if (!ws.length) return "Item";
  const last = ws[ws.length - 1],
    one = singular(last);
  return one === last ? `${ws.map(cap).join("")}Item` : [...ws.slice(0, -1), one].map(cap).join("");
}

/** Names a type of ours had better not have: what the languages call their own. */
const TAKEN = new Set([
  "String",
  "Number",
  "Boolean",
  "Bool",
  "Object",
  "Array",
  "Date",
  "Map",
  "Set",
  "List",
  "Dict",
  "Any",
  "Int",
  "Integer",
  "Long",
  "Float",
  "Double",
  "Record",
  "Type",
  "Error",
  "Function",
  "Symbol",
  "Promise",
  "Optional",
  "Option",
  "Uuid",
  "Guid",
  "Time",
  "Data",
  "Self",
  "Vec",
  "Value",
  "Result",
  "Box",
  "None",
  "Null",
  "Unknown",
  "Never",
  "Void",
  "Class",
  "Enum",
  "Struct",
  "Interface",
  "Field",
  "Instant",
  "Decimal",
  "Bytes",
  "Char",
  "Unit",
  "Nothing",
  "Some",
  "Ok",
  "Err",
  "Iterator",
  "Exception",
  "Readonly",
  "Partial",
  "Required",
  "Pick",
  "Omit",
  "Json",
  "Z",
]);

interface Decl {
  name: string;
  obj: Extract<Alt, { k: "obj" }>;
}
interface Named {
  root: Ty;
  rootName: string;
  /** A name for the whole when the root isn't one object (a list, a union). */ alias: string | null;
  decls: Decl[];
  /** The same, each after the ones it uses. */ deps: Decl[];
}

/** Gives every object a type name: the root's is the one asked for, the others are named from their key (a list's
 *  elements in the singular). Two objects of one name share a type when they're the same shape; otherwise the later
 *  one takes its parent's name in front. */
function nameAll(root: Ty, asked: string): Named {
  const given = asked.trim();
  const rootName = startable(plainIdent(given) ? given : pascal(given), "T", "Root");
  const pure = root.alts.length === 1 && root.alts[0].k === "obj" && !root.null;
  let alias: string | null = null,
    rootHint = rootName;
  if (!pure) {
    const list = root.alts.length === 1 && root.alts[0].k === "arr";
    const last = wordsOf(rootName).pop() || "";
    // ("Users" for a list: the list is Users and one of them a User. "User" for a list: a User, and the list UserList.)
    if (list && singular(last) !== last) {
      alias = rootName;
      rootHint = elementName(rootName);
    } else if (list) {
      alias = `${rootName}List`;
      rootHint = rootName;
    } else {
      alias = rootName;
      rootHint = `${rootName}Object`;
    }
  }
  const used = new Map<string, string>();
  if (alias) used.set(alias, "(the whole)");
  const decls: Decl[] = [];
  const queue: { ty: Ty; hint: string; parent: string; inList: boolean; isRoot: boolean }[] = [
    { ty: root, hint: rootHint, parent: "", inList: false, isRoot: true },
  ];
  for (let q = 0; q < queue.length; q++) {
    const { ty, hint, parent, inList, isRoot } = queue[q];
    for (const a of ty.alts) {
      if (a.k === "arr")
        queue.push({
          ty: a.of,
          hint: inList || isRoot ? hint : elementName(hint),
          parent,
          inList: true,
          isRoot: false,
        });
      else if (a.k === "obj") {
        const s = sig({ null: false, undef: false, alts: [a] });
        let base = startable(isRoot || /^[A-Z][A-Za-z0-9]*$/.test(hint) ? hint : pascal(hint), "T", "Item");
        if (TAKEN.has(base) && !isRoot) base = parent ? `${parent}${base}` : `${base}Type`;
        let name = base;
        if (used.has(name) && used.get(name) !== s) {
          name = `${parent}${base}`;
          for (let n = 2; used.has(name) && used.get(name) !== s; n++) name = `${parent}${base}${n}`;
        }
        if (!used.has(name)) {
          used.set(name, s);
          decls.push({ name, obj: a });
        }
        a.name = name;
        for (const [key, f] of a.fields)
          queue.push({ ty: f.ty, hint: key, parent: name, inList: false, isRoot: false });
      }
    }
  }
  // Each after the ones it uses (Python and Zod need a name before it's used).
  const deps: Decl[] = [],
    seen = new Set<string>();
  const byName = new Map(decls.map((d) => [d.name, d]));
  const visitTy = (ty: Ty) => {
    for (const a of ty.alts) {
      if (a.k === "arr") visitTy(a.of);
      else if (a.k === "obj") visit(byName.get(a.name)!);
    }
  };
  const visit = (d: Decl) => {
    if (seen.has(d.name)) return;
    seen.add(d.name);
    for (const f of d.obj.fields.values()) visitTy(f.ty);
    deps.push(d);
  };
  visitTy(root);
  return { root, rootName, alias, decls, deps };
}

// ---------------------------------------------------------------------------------------------------------------
// What the writers share

/** How one language writes a type. `arr` gets the element's type both written and as it is. */
interface Words {
  prim(a: { k: PrimKind; local?: boolean }): string;
  arr(inner: string, of: Ty): string;
  /** None: the language has no "one of these", and `unknown` is written instead. */
  union?(parts: string[]): string;
  unknown: string;
  nul(t: string, ty: Ty): string;
  ref?(name: string): string;
}
function core(ty: Ty, w: Words): string {
  if (!ty.alts.length) return w.unknown;
  const parts = ty.alts.map((a) =>
    a.k === "arr" ? w.arr(full(a.of, w), a.of) : a.k === "obj" ? (w.ref ? w.ref(a.name) : a.name) : w.prim(a),
  );
  return parts.length === 1 ? parts[0] : w.union ? w.union([...new Set(parts)]) : w.unknown;
}
const full = (ty: Ty, w: Words): string => (ty.null ? w.nul(core(ty, w), ty) : core(ty, w));
/** Whether a type is written as the language's "anything" (nothing known, or several things where there's no union). */
const loose = (ty: Ty) => ty.alts.length !== 1;

/** For a language without unions: what the mixed values were, to say in a comment beside the field. */
function mixedNote(ty: Ty): string {
  const say = (a: Alt): string =>
    a.k === "arr"
      ? "list"
      : a.k === "obj"
        ? a.name
        : a.k === "bool"
          ? "boolean"
          : a.k === "int" || a.k === "long"
            ? "integer"
            : a.k === "float"
              ? "number"
              : a.k === "str"
                ? "string"
                : a.k === "date"
                  ? "date"
                  : a.k === "datetime"
                    ? "time"
                    : "UUID";
  if (ty.alts.length > 1) return ty.alts.map(say).join(" or ");
  const a = ty.alts[0];
  return a?.k === "arr" ? mixedNote(a.of) : "";
}

interface F {
  key: string;
  name: string;
  ty: Ty;
  optional: boolean;
  nullable: boolean;
  renamed: boolean;
}
/** A type's fields as a language writes them: each with its name there (made valid, and different from the others'),
 *  whether it may be left out, and whether it may be null (`ty.null` says the same). */
function fieldsOf(
  d: Decl,
  o: Options,
  nameOf: (key: string) => string,
  finish: (name: string) => string = (x) => x,
): F[] {
  const taken = new Set<string>();
  return [...d.obj.fields].map(([key, f]) => {
    let optional = f.missing || f.ty.undef,
      nullable = f.ty.null;
    if (optional && o.missing === "nullable") {
      optional = false;
      nullable = true;
    }
    const base = nameOf(key);
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base}${n}`;
    taken.add(name);
    // (`finish`: what a language puts around a name that is one of its own words, once the name is settled.)
    name = finish(name);
    return { key, name, ty: { ...f.ty, null: nullable, undef: false }, optional, nullable, renamed: name !== key };
  });
}
const q = (s: string) => JSON.stringify(s);
const lines = (parts: (string | false | null | undefined)[]) =>
  parts.filter((p): p is string => typeof p === "string").join("\n");
const blocks = (parts: string[]) => parts.filter(Boolean).join("\n\n") + "\n";
const pad = (s: string, n: number) => s + " ".repeat(Math.max(0, n - s.length));

// ---------------------------------------------------------------------------------------------------------------
// TypeScript, Zod, JSDoc, JSON Schema

const TS: Words = {
  prim: (a) => (a.k === "bool" ? "boolean" : isNum(a.k) ? "number" : "string"),
  arr: (t) => (/[ |]/.test(t) ? `(${t})[]` : `${t}[]`),
  union: (p) => p.join(" | "),
  unknown: "unknown",
  nul: (t, ty) => (ty.alts.length ? `${t} | null` : "null"),
};
const tsKey = (key: string) => (/^[A-Za-z_$][\w$]*$/.test(key) ? key : q(key));

function typescript(n: Named, o: Options, form: "interface" | "type"): string {
  const ex = o.exported ? "export " : "",
    ro = o.readonly ? "readonly " : "";
  const out = n.decls.map((d) => {
    const body = fieldsOf(d, o, (k) => k).map(
      (f) => `  ${ro}${tsKey(f.key)}${f.optional ? "?" : ""}: ${full(f.ty, TS)};`,
    );
    const inner = body.length ? `{\n${body.join("\n")}\n}` : "{}";
    return form === "interface" ? `${ex}interface ${d.name} ${inner}` : `${ex}type ${d.name} = ${inner};`;
  });
  if (n.alias) out.unshift(`${ex}type ${n.alias} = ${full(n.root, TS)};`);
  return blocks(out);
}

function zod(n: Named, o: Options): string {
  const ex = o.exported ? "export " : "";
  const Z: Words = {
    prim: (a) =>
      a.k === "bool"
        ? "z.boolean()"
        : a.k === "float"
          ? "z.number()"
          : isNum(a.k)
            ? "z.number().int()"
            : a.k === "date"
              ? "z.string().date()"
              : a.k === "datetime"
                ? `z.string().datetime({ ${a.local ? "local" : "offset"}: true })`
                : a.k === "uuid"
                  ? "z.string().uuid()"
                  : "z.string()",
    arr: (t) => `z.array(${t})`,
    union: (p) => `z.union([${p.join(", ")}])`,
    unknown: "z.unknown()",
    nul: (t, ty) => (ty.alts.length ? `${t}.nullable()` : "z.null()"),
    ref: (name) => `${name}Schema`,
  };
  const field = (f: F) =>
    f.optional && f.nullable && f.ty.alts.length
      ? `${core(f.ty, Z)}.nullish()`
      : `${full(f.ty, Z)}${f.optional ? ".optional()" : ""}`;
  const out = n.deps.map((d) => {
    const body = fieldsOf(d, o, (k) => k).map((f) => `  ${tsKey(f.key)}: ${field(f)},`);
    return `${ex}const ${d.name}Schema = z.object({${body.length ? `\n${body.join("\n")}\n` : ""}})${o.readonly ? ".readonly()" : ""};\n${ex}type ${d.name} = z.infer<typeof ${d.name}Schema>;`;
  });
  if (n.alias)
    out.push(
      `${ex}const ${n.alias}Schema = ${full(n.root, Z)};\n${ex}type ${n.alias} = z.infer<typeof ${n.alias}Schema>;`,
    );
  return blocks([`import { z } from "zod";`, ...out]);
}

function jsdoc(n: Named, o: Options): string {
  const out = n.decls.map((d) => {
    const fs = fieldsOf(d, o, (k) => k);
    // (A key that isn't a name can't be a @property; the whole type is written as an object instead.)
    if (fs.some((f) => !/^[A-Za-z_$][\w$]*$/.test(f.key)))
      return `/**\n * @typedef {{\n${fs.map((f) => ` *   ${tsKey(f.key).replace(/\*\//g, "*\\/")}${f.optional ? "?" : ""}: ${full(f.ty, TS)},`).join("\n")}\n * }} ${d.name}\n */`;
    return lines([
      "/**",
      ` * @typedef {Object} ${d.name}`,
      ...fs.map((f) => ` * @property {${full(f.ty, TS)}} ${f.optional ? `[${f.key}]` : f.key}`),
      " */",
    ]);
  });
  if (n.alias) out.unshift(`/** @typedef {${full(n.root, TS)}} ${n.alias} */`);
  return blocks(out);
}

/** JSON with two spaces, small leaves on one line ({ "type": "string" }). */
function pretty(v: unknown, ind: string): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  const flat = (x: unknown) => x === null || typeof x !== "object";
  if (Array.isArray(v)) {
    if (v.every(flat)) {
      const one = `[${v.map((x) => JSON.stringify(x)).join(", ")}]`;
      if (one.length + ind.length <= 96) return one;
    }
    return `[\n${v.map((x) => `${ind}  ${pretty(x, `${ind}  `)}`).join(",\n")}\n${ind}]`;
  }
  const entries = Object.entries(v as Record<string, unknown>);
  if (!entries.length) return "{}";
  if (
    entries.every(([, x]) => flat(x) || (Array.isArray(x) && x.every(flat) && x.length <= 4)) &&
    entries.length <= 3 &&
    ind
  ) {
    const one = `{ ${entries.map(([k, x]) => `${JSON.stringify(k)}: ${Array.isArray(x) ? `[${x.map((y) => JSON.stringify(y)).join(", ")}]` : JSON.stringify(x)}`).join(", ")} }`;
    if (one.length + ind.length <= 96) return one;
  }
  return `{\n${entries.map(([k, x]) => `${ind}  ${JSON.stringify(k)}: ${pretty(x, `${ind}  `)}`).join(",\n")}\n${ind}}`;
}

function jsonSchema(n: Named, o: Options): string {
  type S = Record<string, unknown>;
  const of = (ty: Ty): S => {
    const parts: S[] = ty.alts.map((a): S =>
      a.k === "arr"
        ? { type: "array", items: of(a.of) }
        : a.k === "obj"
          ? { $ref: `#/$defs/${a.name}` }
          : a.k === "bool"
            ? { type: "boolean" }
            : a.k === "float"
              ? { type: "number" }
              : isNum(a.k)
                ? { type: "integer" }
                : // (JSON Schema's date-time has a time zone in it, so a time without one is plain text.)
                  a.k === "str" || (a.k === "datetime" && a.local)
                  ? { type: "string" }
                  : { type: "string", format: a.k === "datetime" ? "date-time" : a.k },
    );
    if (ty.null) parts.push({ type: "null" });
    if (!parts.length) return {};
    if (parts.length === 1) return parts[0];
    return parts.every((p) => Object.keys(p).length === 1 && typeof p.type === "string")
      ? { type: parts.map((p) => p.type) }
      : { anyOf: parts };
  };
  const decl = (d: Decl): S => {
    const fs = fieldsOf(d, o, (k) => k),
      required = fs.filter((f) => !f.optional).map((f) => f.key);
    return {
      type: "object",
      properties: Object.fromEntries(fs.map((f) => [f.key, of(f.ty)])),
      ...(required.length ? { required } : {}),
    };
  };
  const rootDecl = n.alias ? null : n.decls[0];
  const defs = n.decls.filter((d) => d !== rootDecl);
  const doc: S = {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    title: n.alias || n.rootName,
    ...(rootDecl ? decl(rootDecl) : of(n.root)),
    ...(defs.length ? { $defs: Object.fromEntries(defs.map((d) => [d.name, decl(d)])) } : {}),
  };
  return pretty(doc, "") + "\n";
}

// ---------------------------------------------------------------------------------------------------------------
// Python

const PY_KEYWORDS = new Set(
  "False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(
    " ",
  ),
);
/** Names a Pydantic model has itself. */
const PYDANTIC_OWN = new Set([
  "copy",
  "json",
  "dict",
  "schema",
  "validate",
  "construct",
  "model_config",
  "model_fields",
  "model_dump",
  "model_validate",
]);

function python(n: Named, o: Options, form: "typeddict" | "dataclass" | "pydantic"): string {
  const need = new Set<string>();
  const raw = form === "typeddict";
  const PY: Words = {
    prim: (a) => {
      if (a.k === "bool") return "bool";
      if (isNum(a.k)) return a.k === "float" ? "float" : "int";
      // (A TypedDict describes the data as it's read, where a date is still text.)
      if (raw || a.k === "str") return "str";
      if (a.k === "uuid") {
        need.add("uuid");
        return "UUID";
      }
      need.add("dt");
      return a.k === "date" ? "dt.date" : "dt.datetime";
    },
    arr: (t) => `list[${t}]`,
    union: (p) => p.join(" | "),
    unknown: "Any",
    nul: (t, ty) => (ty.alts.length ? `${t} | None` : "None"),
  };
  const pyIdent = (key: string) => /^[\p{L}_][\p{L}\p{N}_]*$/u.test(key);
  const valid = (key: string) =>
    pyIdent(key) && !PY_KEYWORDS.has(key) && !(form === "pydantic" && (key.startsWith("_") || PYDANTIC_OWN.has(key)));
  const nameOf = (key: string) => {
    if (valid(key)) return key;
    const s = startable(snake(key), "n_", "field");
    return valid(s) ? s : `${s}_`;
  };
  const out = n.deps.map((d) => {
    const fs = fieldsOf(d, o, raw ? (k) => k : nameOf);
    if (form === "typeddict") {
      const type = (f: F) => {
        let t = full(f.ty, PY);
        if (o.readonly) {
          need.add("ReadOnly");
          t = `ReadOnly[${t}]`;
        }
        if (f.optional) {
          need.add("NotRequired");
          t = `NotRequired[${t}]`;
        }
        return t;
      };
      if (!fs.length) return `class ${d.name}(TypedDict):\n    pass`;
      // (Keys that aren't names can only be written the other way, as a dict of them.)
      if (fs.some((f) => !pyIdent(f.key) || PY_KEYWORDS.has(f.key)))
        return `${d.name} = TypedDict("${d.name}", {\n${fs.map((f) => `    ${q(f.key)}: ${type(f)},`).join("\n")}\n})`;
      return `class ${d.name}(TypedDict):\n${fs.map((f) => `    ${f.key}: ${type(f)}`).join("\n")}`;
    }
    const typed = (f: F) => `${full(f.ty, PY)}${f.optional && !f.nullable && f.ty.alts.length ? " | None" : ""}`;
    if (form === "dataclass") {
      // (Fields with a default come after the ones without, as Python wants.)
      const sorted = [...fs.filter((f) => !f.optional), ...fs.filter((f) => f.optional)];
      const body = sorted.map(
        (f) => `    ${f.name}: ${typed(f)}${f.optional ? " = None" : ""}${f.renamed ? `  # ${q(f.key)}` : ""}`,
      );
      return `@dataclass${o.readonly ? "(frozen=True)" : ""}\nclass ${d.name}:\n${body.length ? body.join("\n") : "    pass"}`;
    }
    const aliased = fs.some((f) => f.renamed);
    const config = [o.readonly && "frozen=True", aliased && "populate_by_name=True"].filter(Boolean).join(", ");
    if (config) need.add("ConfigDict");
    if (aliased) need.add("Field");
    const body = fs.map(
      (f) =>
        `    ${f.name}: ${typed(f)}${f.renamed ? ` = Field(${f.optional ? "default=None, " : ""}alias=${q(f.key)})` : f.optional ? " = None" : ""}`,
    );
    return lines([
      `class ${d.name}(BaseModel):`,
      config ? `    model_config = ConfigDict(${config})` : null,
      config && body.length ? "" : null,
      ...body,
      !config && !body.length ? "    pass" : null,
    ]);
  });
  if (n.alias) out.push(`${n.alias} = ${full(n.root, PY)}`);
  // (Whether Any is used is told from what was written: a field that is only ever null is None, not Any.)
  if (out.some((x) => /\bAny\b/.test(x))) need.add("Any");
  const typing = [
    need.has("Any") && "Any",
    need.has("NotRequired") && "NotRequired",
    need.has("ReadOnly") && "ReadOnly",
    raw && n.decls.length > 0 && "TypedDict",
  ]
    .filter(Boolean)
    .join(", ");
  const head = lines([
    need.has("dt") ? "import datetime as dt" : null,
    form === "dataclass" ? "from dataclasses import dataclass" : null,
    typing ? `from typing import ${typing}` : null,
    need.has("uuid") ? "from uuid import UUID" : null,
  ]);
  // (What isn't Python's own comes after a line of space.)
  const theirs =
    form === "pydantic" && n.decls.length
      ? `from pydantic import ${["BaseModel", need.has("ConfigDict") && "ConfigDict", need.has("Field") && "Field"].filter(Boolean).join(", ")}`
      : "";
  return [[head, theirs].filter(Boolean).join("\n\n"), ...out].filter(Boolean).join("\n\n\n") + "\n";
}

// ---------------------------------------------------------------------------------------------------------------
// Go, Rust

const GO_INITIALS = new Set([
  "id",
  "uid",
  "url",
  "uri",
  "http",
  "https",
  "api",
  "uuid",
  "json",
  "html",
  "xml",
  "ip",
  "sql",
  "cpu",
  "ui",
  "tls",
  "ssh",
  "tcp",
  "udp",
  "dns",
  "ascii",
  "utf8",
  "eof",
  "acl",
  "ttl",
  "os",
]);

function go(n: Named, o: Options): string {
  let time = false;
  const typeName = (name: string) => (o.exported ? name : name.charAt(0).toLowerCase() + name.slice(1));
  const GO: Words = {
    prim: (a) => {
      if (a.k === "datetime" && !a.local) {
        time = true;
        return "time.Time";
      }
      return a.k === "bool"
        ? "bool"
        : a.k === "int"
          ? "int"
          : a.k === "long"
            ? "int64"
            : a.k === "float"
              ? "float64"
              : "string";
    },
    arr: (t) => `[]${t}`,
    unknown: "any",
    // (A list and "any" can be nil as they are; the rest need a pointer to be.)
    nul: (t, ty) => (loose(ty) || ty.alts[0].k === "arr" ? t : `*${t}`),
    ref: typeName,
  };
  const nameOf = (key: string) =>
    startable(
      wordsOf(key)
        .map((w) => (GO_INITIALS.has(w) ? w.toUpperCase() : cap(w)))
        .join(""),
      "N",
      "Field",
    );
  const out = n.decls.map((d) => {
    const rows = fieldsOf(d, o, nameOf).map((f) => {
      const type = f.optional && !f.nullable ? GO.nul(core(f.ty, GO), f.ty) : full(f.ty, GO);
      const note = loose(f.ty) || f.ty.alts[0].k === "arr" ? mixedNote(f.ty) : "";
      const tag = `json:${q(`${f.key}${f.optional ? ",omitempty" : ""}`)}`;
      // (A tag is written between ` `, unless its key has a ` or a line break in it: then as text in quotes.)
      return [f.name, type, `${/[`\n\r]/.test(f.key) ? q(tag) : `\`${tag}\``}${note ? ` // ${note}` : ""}`];
    });
    const w0 = Math.max(0, ...rows.map((r) => r[0].length)),
      w1 = Math.max(0, ...rows.map((r) => r[1].length));
    return rows.length
      ? `type ${typeName(d.name)} struct {\n${rows.map((r) => `\t${pad(r[0], w0)} ${pad(r[1], w1)} ${r[2]}`).join("\n")}\n}`
      : `type ${typeName(d.name)} struct{}`;
  });
  if (n.alias)
    out.unshift(
      `type ${typeName(n.alias)} ${n.root.null && !loose(n.root) && n.root.alts[0].k !== "arr" ? "*" : ""}${core(n.root, GO)}`,
    );
  return blocks([time ? `import "time"` : "", ...out]);
}

const RUST_KEYWORDS = new Set(
  "as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while abstract become box do final macro override priv try typeof unsized virtual yield".split(
    " ",
  ),
);

function rust(n: Named, o: Options): string {
  const pub = o.exported ? "pub " : "";
  const RS: Words = {
    prim: (a) =>
      a.k === "bool"
        ? "bool"
        : a.k === "int" || a.k === "long"
          ? "i64"
          : a.k === "float"
            ? "f64"
            : a.k === "date"
              ? "chrono::NaiveDate"
              : a.k === "datetime"
                ? a.local
                  ? "chrono::NaiveDateTime"
                  : "chrono::DateTime<chrono::Utc>"
                : a.k === "uuid"
                  ? "uuid::Uuid"
                  : "String",
    arr: (t) => `Vec<${t}>`,
    unknown: "serde_json::Value",
    // (serde_json's Value has a null of its own.)
    nul: (t, ty) => (loose(ty) ? t : `Option<${t}>`),
  };
  const nameOf = (key: string) => {
    const s = startable(snake(key), "_", "field");
    return RUST_KEYWORDS.has(s) ? `${s}_` : s;
  };
  /** What serde makes of a field's name under rename_all = "camelCase". */
  const serdeCamel = (name: string) =>
    name
      .split("_")
      .filter(Boolean)
      .map((w, i) => (i ? cap(w) : w))
      .join("");
  const out = n.decls.map((d) => {
    const fs = fieldsOf(d, o, nameOf);
    // (When the keys are camelCase throughout, one line says so instead of a rename on every field.)
    const camelAll = fs.length > 0 && fs.every((f) => serdeCamel(f.name) === f.key) && fs.some((f) => f.name !== f.key);
    const body = fs.flatMap((f) => {
      const some = (f.optional || f.nullable) && !loose(f.ty),
        note = mixedNote(f.ty);
      const attrs = [
        (camelAll ? serdeCamel(f.name) : f.name) !== f.key ? `rename = ${q(f.key)}` : "",
        f.optional ? (some ? `default, skip_serializing_if = "Option::is_none"` : "default") : "",
      ]
        .filter(Boolean)
        .join(", ");
      const type = some ? `Option<${core(f.ty, RS)}>` : core(f.ty, RS);
      return [
        attrs ? `    #[serde(${attrs})]` : null,
        `    ${pub}${f.name}: ${type},${note ? ` // ${note}` : ""}`,
      ].filter((x): x is string => !!x);
    });
    return lines([
      "#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]",
      camelAll ? `#[serde(rename_all = "camelCase")]` : null,
      body.length ? `${pub}struct ${d.name} {` : `${pub}struct ${d.name} {}`,
      ...body,
      body.length ? "}" : null,
    ]);
  });
  if (n.alias) out.unshift(`${pub}type ${n.alias} = ${full(n.root, RS)};`);
  return blocks([n.decls.length ? "use serde::{Deserialize, Serialize};" : "", ...out]);
}

// ---------------------------------------------------------------------------------------------------------------
// C#, Java, Kotlin, Swift, PHP

function csharp(n: Named, o: Options, form: "class" | "record"): string {
  const need = new Set<string>();
  const vis = o.exported ? "public" : "internal";
  const CS: Words = {
    prim: (a) => {
      if (a.k === "date" || a.k === "datetime" || a.k === "uuid") need.add("System");
      return a.k === "bool"
        ? "bool"
        : a.k === "int"
          ? "int"
          : a.k === "long"
            ? "long"
            : a.k === "float"
              ? "double"
              : a.k === "date"
                ? "DateOnly"
                : a.k === "datetime"
                  ? a.local
                    ? "DateTime"
                    : "DateTimeOffset"
                  : a.k === "uuid"
                    ? "Guid"
                    : "string";
    },
    arr: (t) => {
      need.add("System.Collections.Generic");
      return `List<${t}>`;
    },
    get unknown() {
      need.add("System.Text.Json");
      return "JsonElement";
    },
    nul: (t) => `${t}?`,
  };
  const out = n.decls.map((d) => {
    // (A member can't have the name of the type it's in.)
    const fs = fieldsOf(d, o, (key) => {
      const s = startable(pascal(key), "_", "Field");
      return s === d.name ? `${s}Value` : s;
    });
    if (fs.length) need.add("System.Text.Json.Serialization");
    const type = (f: F) => `${core(f.ty, CS)}${f.optional || f.nullable ? "?" : ""}`;
    const note = (f: F) => {
      const m = mixedNote(f.ty);
      return m ? ` // ${m}` : "";
    };
    if (form === "record") {
      const sorted = [...fs.filter((f) => !f.optional), ...fs.filter((f) => f.optional)];
      const rows = sorted.map(
        (f, i) =>
          `    [property: JsonPropertyName(${q(f.key)})] ${type(f)} ${f.name}${f.optional ? " = null" : ""}${i < sorted.length - 1 ? "," : ""}${note(f)}`,
      );
      return rows.length ? `${vis} record ${d.name}(\n${rows.join("\n")}\n);` : `${vis} record ${d.name}();`;
    }
    const rows = fs.map(
      (f) =>
        `    [JsonPropertyName(${q(f.key)})]\n    public ${f.optional ? "" : "required "}${type(f)} ${f.name} { get; ${o.readonly ? "init" : "set"}; }${note(f)}`,
    );
    return `${vis} class ${d.name}\n{\n${rows.join("\n\n")}${rows.length ? "\n" : ""}}`;
  });
  if (n.alias) out.unshift(`// What was pasted is a ${full(n.root, CS)}.`);
  const usings = [...need]
    .sort()
    .map((u) => `using ${u};`)
    .join("\n");
  return blocks([usings, ...out]);
}

const JAVA_KEYWORDS = new Set(
  "abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null var record yield".split(
    " ",
  ),
);

function java(n: Named, o: Options): string {
  const need = new Set<string>();
  const make = (boxed: boolean): Words => ({
    prim: (a) => {
      if (a.k === "date") {
        need.add("java.time.LocalDate");
        return "LocalDate";
      }
      if (a.k === "datetime") {
        const t = a.local ? "LocalDateTime" : "OffsetDateTime";
        need.add(`java.time.${t}`);
        return t;
      }
      if (a.k === "uuid") {
        need.add("java.util.UUID");
        return "UUID";
      }
      return a.k === "bool"
        ? boxed
          ? "Boolean"
          : "boolean"
        : a.k === "int"
          ? boxed
            ? "Integer"
            : "int"
          : a.k === "long"
            ? boxed
              ? "Long"
              : "long"
            : a.k === "float"
              ? boxed
                ? "Double"
                : "double"
              : "String";
    },
    arr: (_t, of) => {
      need.add("java.util.List");
      return `List<${core(of, BOXED)}>`;
    },
    unknown: "Object",
    nul: (t) => t,
  });
  const BOXED: Words = make(true),
    PLAIN = make(false);
  const nameOf = (key: string) => {
    const s = startable(camel(key), "_", "field");
    return JAVA_KEYWORDS.has(s) ? `${s}_` : s;
  };
  const out = n.decls.map((d, i) => {
    const fs = fieldsOf(d, o, nameOf);
    const rows = fs.map((f, k) => {
      if (f.renamed) need.add("com.fasterxml.jackson.annotation.JsonProperty");
      const note = [f.optional ? "may be left out" : f.nullable ? "may be null" : "", mixedNote(f.ty)]
        .filter(Boolean)
        .join("; ");
      return `    ${f.renamed ? `@JsonProperty(${q(f.key)}) ` : ""}${core(f.ty, f.optional || f.nullable ? BOXED : PLAIN)} ${f.name}${k < fs.length - 1 ? "," : ""}${note ? ` // ${note}` : ""}`;
    });
    // (One file holds one public type: the first one.)
    const vis = o.exported && i === 0 ? "public " : "";
    return rows.length ? `${vis}record ${d.name}(\n${rows.join("\n")}\n) {}` : `${vis}record ${d.name}() {}`;
  });
  if (n.alias) {
    const t = core(n.root, BOXED);
    out.unshift(`// What was pasted is a ${t}.`);
  }
  return blocks([
    [...need]
      .sort()
      .map((u) => `import ${u};`)
      .join("\n"),
    ...out,
  ]);
}

const KOTLIN_KEYWORDS = new Set(
  "as break class continue do else false for fun if in interface is null object package return super this throw true try typealias typeof val var when while".split(
    " ",
  ),
);

function kotlin(n: Named, o: Options): string {
  const need = new Set<string>();
  const vis = o.exported ? "" : "internal ";
  const KT: Words = {
    prim: (a) => {
      if (a.k === "date") {
        need.add("kotlinx.datetime.LocalDate");
        return "LocalDate";
      }
      if (a.k === "datetime") {
        const t = a.local ? "LocalDateTime" : "Instant";
        need.add(`kotlinx.datetime.${t}`);
        return t;
      }
      return a.k === "bool"
        ? "Boolean"
        : a.k === "int"
          ? "Int"
          : a.k === "long"
            ? "Long"
            : a.k === "float"
              ? "Double"
              : "String";
    },
    arr: (t) => `List<${t}>`,
    get unknown() {
      need.add("kotlinx.serialization.json.JsonElement");
      return "JsonElement";
    },
    nul: (t) => `${t}?`,
  };
  const nameOf = (key: string) => startable(camel(key), "_", "field");
  const ticks = (s: string) => (KOTLIN_KEYWORDS.has(s) ? `\`${s}\`` : s);
  const out = n.decls.map((d) => {
    const rows = fieldsOf(d, o, nameOf, ticks).map((f) => {
      const renamed = f.name.replace(/`/g, "") !== f.key;
      if (renamed) need.add("kotlinx.serialization.SerialName");
      const note = mixedNote(f.ty);
      return `    ${renamed ? `@SerialName(${q(f.key).replace(/\$/g, "\\$")}) ` : ""}${o.readonly ? "val" : "var"} ${f.name}: ${core(f.ty, KT)}${f.optional || f.nullable ? "?" : ""}${f.optional ? " = null" : ""},${note ? ` // ${note}` : ""}`;
    });
    need.add("kotlinx.serialization.Serializable");
    // (A data class needs at least one field.)
    return rows.length
      ? `@Serializable\n${vis}data class ${d.name}(\n${rows.join("\n")}\n)`
      : `@Serializable\n${vis}class ${d.name}`;
  });
  if (n.alias) out.unshift(`${vis}typealias ${n.alias} = ${full(n.root, KT)}`);
  return blocks([
    [...need]
      .sort()
      .map((u) => `import ${u}`)
      .join("\n"),
    ...out,
  ]);
}

const SWIFT_KEYWORDS = new Set(
  "associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public rethrows static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch false is nil super self Self throw throws true try Any Type".split(
    " ",
  ),
);
/** Swift has no "anything" that can be decoded, so the result brings one along when it needs it. */
const SWIFT_JSON = (vis: string) => `/// Any JSON value: for what has no single type above.
${vis}enum JSONValue: Codable, Equatable {
    case null, bool(Bool), number(Double), string(String), array([JSONValue]), object([String: JSONValue])

    ${vis}init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .string(v) }
        else if let v = try? c.decode([JSONValue].self) { self = .array(v) }
        else { self = .object(try c.decode([String: JSONValue].self)) }
    }

    ${vis}func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .number(let v): try c.encode(v)
        case .string(let v): try c.encode(v)
        case .array(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }
}`;

function swift(n: Named, o: Options): string {
  let json = false,
    dates = false;
  const vis = o.exported ? "public " : "";
  const SW: Words = {
    prim: (a) => {
      if (a.k === "datetime" && !a.local) {
        dates = true;
        return "Date";
      }
      return a.k === "bool"
        ? "Bool"
        : a.k === "int" || a.k === "long"
          ? "Int"
          : a.k === "float"
            ? "Double"
            : a.k === "uuid"
              ? "UUID"
              : "String";
    },
    arr: (t) => `[${t}]`,
    get unknown() {
      json = true;
      return "JSONValue";
    },
    nul: (t) => `${t}?`,
  };
  const nameOf = (key: string) => startable(camel(key), "_", "field");
  const out = n.decls.map((d) => {
    const fs = fieldsOf(d, o, nameOf, (s) => (SWIFT_KEYWORDS.has(s) ? `\`${s}\`` : s));
    const rows = fs.map((f) => {
      const note = mixedNote(f.ty);
      return `    ${vis}${o.readonly ? "let" : "var"} ${f.name}: ${core(f.ty, SW)}${f.optional || f.nullable ? "?" : ""}${note ? ` // ${note}` : ""}`;
    });
    const keys = fs.some((f) => f.name.replace(/`/g, "") !== f.key)
      ? `\n\n    enum CodingKeys: String, CodingKey {\n${fs.map((f) => `        case ${f.name}${f.name.replace(/`/g, "") !== f.key ? ` = ${q(f.key).replace(/\\u([0-9a-f]{4})/g, "\\u{$1}")}` : ""}`).join("\n")}\n    }`
      : "";
    return rows.length
      ? `${vis}struct ${d.name}: Codable {\n${rows.join("\n")}${keys}\n}`
      : `${vis}struct ${d.name}: Codable {}`;
  });
  if (n.alias) out.unshift(`${vis}typealias ${n.alias} = ${full(n.root, SW)}`);
  return blocks([
    `import Foundation${dates ? "\n\n// The dates here are read with: decoder.dateDecodingStrategy = .iso8601" : ""}`,
    ...out,
    json ? SWIFT_JSON(vis) : "",
  ]);
}

function php(n: Named, o: Options): string {
  const when = (a: { k: PrimKind }) => a.k === "date" || a.k === "datetime";
  const PHP: Words = {
    prim: (a) =>
      a.k === "bool"
        ? "bool"
        : a.k === "int" || a.k === "long"
          ? "int"
          : a.k === "float"
            ? "float"
            : when(a)
              ? "\\DateTimeImmutable"
              : "string",
    arr: () => "array",
    union: (p) => p.join("|"),
    unknown: "mixed",
    // ("mixed" has null in it; a union takes |null, one type a question mark.)
    nul: (t, ty) => (!ty.alts.length ? t : ty.alts.length > 1 ? `${t}|null` : `?${t}`),
  };
  /** What's in a list, for the tools that read doc comments (PHP itself only knows "array"). */
  const DOC: Words = { ...PHP, arr: (t) => `list<${t}>`, nul: (t, ty) => (ty.alts.length ? `${t}|null` : "null") };
  const hasList = (ty: Ty) => ty.alts.some((a) => a.k === "arr");
  const nameOf = (key: string) => (plainIdent(key) && key !== "this" ? key : startable(camel(key), "_", "field"));
  const out = n.decls.map((d) => {
    const fs = fieldsOf(d, o, nameOf);
    const sorted = [...fs.filter((f) => !f.optional), ...fs.filter((f) => f.optional)];
    const rows = sorted.flatMap((f) => {
      const type = f.optional && !f.nullable ? PHP.nul(core(f.ty, PHP), f.ty) : full(f.ty, PHP);
      return [
        hasList(f.ty) ? `        /** @var ${full(f.ty, DOC)} */` : null,
        `        public ${o.readonly ? "readonly " : ""}${type} $${f.name}${f.optional ? " = null" : ""},${f.renamed ? ` // ${q(f.key)}` : ""}`,
      ].filter((x): x is string => !!x);
    });
    return rows.length
      ? `final class ${d.name}\n{\n    public function __construct(\n${rows.join("\n")}\n    ) {}\n}`
      : `final class ${d.name}\n{\n}`;
  });
  if (n.alias) out.unshift(`// What was pasted is a ${full(n.root, DOC)}.`);
  return blocks(out);
}

// ---------------------------------------------------------------------------------------------------------------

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
