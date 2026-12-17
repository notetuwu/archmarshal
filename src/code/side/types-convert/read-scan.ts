// Reading, the ground: the values read (Node), the error with its place, and the Scan that walks the text (where it
// is, how deep, spaces and comments skipped, what stands there for a message), with text() for a quoted string.
import i18n from "i18next";

export type Node =
  | { k: "null" | "undef" }
  | { k: "bool" }
  | { k: "num"; v: number; int: boolean }
  | { k: "str"; v: string; when?: boolean }
  | { k: "arr"; items: Node[] }
  | { k: "obj"; entries: [string, Node][] };

export class ReadError extends Error {
  constructor(
    message: string,
    public pos: number,
  ) {
    super(message);
  }
}

export const IDENT = /[\p{L}_$][\p{L}\p{N}_$]*/uy;
export const NUMBER =
  /[+-]?(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)n?/y;
/** What may stand before the object when it was copied out of code: `const x: T =`, `export default`, `x =`, `return`. */
export const LEAD =
  /(?:export\s+default\s+|module\.exports\s*=\s*|(?:export\s+)?(?:const|let|var)\s+[\w$]+\s*(?::(?:=>|[^=])+?)?=(?![=>])\s*|return\s+|[\w$.]+\s*=(?![=>])\s*)/y;
export const TAIL = /(?:\s*(?:as\s+const|satisfies\s+[\w$.<>[\]]+))*\s*;?/y;

/** Where the reading is in the text, and the small steps every part of it takes. */
export class Scan {
  i = 0;
  depth = 0;
  constructor(public src: string) {}
  fail(message: string, at = this.i): never {
    throw new ReadError(message, Math.min(at, this.src.length));
  }
  // (What stands there: a whole word when it's one, so it can be found by eye: there is "tags", not there is "t".)
  found() {
    const { src, i } = this;
    if (i >= src.length) return i18n.t("codeTools:types.found.end");
    if (src[i] === "\n" || src[i] === "\r") return i18n.t("codeTools:types.found.lineBreak");
    const word = /[\p{L}\p{N}_$]+/uy;
    word.lastIndex = i;
    const w = word.exec(src)?.[0] || src[i];
    return i18n.t("codeTools:types.found.word", { word: w.length > 24 ? `${w.slice(0, 24)}…` : w });
  }
  space() {
    const src = this.src;
    for (;;) {
      const c = src[this.i];
      if (c === "/" && src[this.i + 1] === "/") {
        const e = src.indexOf("\n", this.i);
        this.i = e < 0 ? src.length : e;
      } else if (c === "/" && src[this.i + 1] === "*") {
        const e = src.indexOf("*/", this.i + 2);
        if (e < 0) this.fail(i18n.t("codeTools:types.error.comment"));
        this.i = e + 2;
      } else if (c === " " || c === "\n" || c === "\t" || c === "\r" || (c !== undefined && /\s/.test(c))) this.i++;
      else return;
    }
  }
  lineOf(pos: number) {
    return this.src.slice(0, pos).split("\n").length;
  }
  at(re: RegExp): string | null {
    re.lastIndex = this.i;
    const m = re.exec(this.src);
    return m && m.index === this.i ? m[0] : null;
  }
}

export function text(s: Scan): string {
  const q = s.src[s.i],
    start = s.i;
  let out = "";
  s.i++;
  for (;;) {
    const c = s.src[s.i];
    if (c === undefined || (c === "\n" && q !== "`")) s.fail(i18n.t("codeTools:types.error.text", { quote: q }), start);
    if (c === q) {
      s.i++;
      return out;
    }
    if (c !== "\\") {
      // (A run of plain characters is taken at once: a big paste is mostly these.)
      let j = s.i + 1;
      while (j < s.src.length) {
        const d = s.src[j];
        if (d === q || d === "\\" || d === "\n") break;
        j++;
      }
      out += s.src.slice(s.i, j);
      s.i = j;
      continue;
    }
    const e = s.src[s.i + 1];
    s.i += 2;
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
      if (s.src[s.i] === "\n") s.i++;
    } else if (e === "x" || e === "u") {
      const m =
        e === "x"
          ? /^[0-9a-fA-F]{2}/.exec(s.src.slice(s.i, s.i + 2))
          : s.src[s.i] === "{"
            ? /^\{([0-9a-fA-F]{1,6})\}/.exec(s.src.slice(s.i, s.i + 8))
            : /^[0-9a-fA-F]{4}/.exec(s.src.slice(s.i, s.i + 4));
      if (!m) s.fail(i18n.t("codeTools:types.error.escape", { escape: `\\${e}` }), s.i - 2);
      else {
        try {
          out += String.fromCodePoint(parseInt(m[1] ?? m[0], 16));
        } catch {
          s.fail(i18n.t("codeTools:types.error.character"), s.i - 2);
        }
        s.i += m[0].length;
      }
    } else if (e === undefined) s.fail(i18n.t("codeTools:types.error.text", { quote: q }), start);
    else out += e;
  }
}
