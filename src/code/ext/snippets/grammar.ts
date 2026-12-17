// The grammar of a snippet as VS Code and the language servers write it (TextMate's): its text read into parts,
// tab stops, placeholders, choices, variables and transforms. parse.ts turns the parts into CodeMirror's template.
export type Node =
  | { t: "text"; text: string }
  | { t: "stop"; n: number; inner: Node[] }
  | { t: "var"; name: string; inner: Node[] | null; tf: Transform | null };
export interface Transform {
  re: string;
  fmt: string;
  flags: string;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*/,
  DIGITS = /^\d+/;

/** Reads a snippet's text into its parts. `stopAt`: the closing brace of the placeholder we're inside ends it. */
export function parse(src: string, at: { i: number }, inside: boolean): Node[] {
  const out: Node[] = [];
  let text = "";
  const flush = () => {
    if (text) {
      out.push({ t: "text", text });
      text = "";
    }
  };
  while (at.i < src.length) {
    const c = src[at.i];
    if (c === "\\" && at.i + 1 < src.length && "$}\\".includes(src[at.i + 1])) {
      text += src[at.i + 1];
      at.i += 2;
      continue;
    }
    if (c === "}" && inside) break;
    if (c !== "$") {
      text += c;
      at.i++;
      continue;
    }
    const rest = src.slice(at.i + 1);
    let m: RegExpExecArray | null;
    if ((m = DIGITS.exec(rest))) {
      flush();
      out.push({ t: "stop", n: +m[0], inner: [] });
      at.i += 1 + m[0].length;
      continue;
    }
    if ((m = NAME.exec(rest))) {
      flush();
      out.push({ t: "var", name: m[0], inner: null, tf: null });
      at.i += 1 + m[0].length;
      continue;
    }
    if (rest[0] !== "{") {
      text += c;
      at.i++;
      continue;
    }
    // ${…}: a number or a name, then "}", ":" and what's in it, "|" and choices, or "/" and a transform.
    const body = rest.slice(1),
      num = DIGITS.exec(body),
      name = num ? null : NAME.exec(body);
    const head = num || name;
    if (!head) {
      text += c;
      at.i++;
      continue;
    }
    const start = at.i;
    at.i += 2 + head[0].length;
    const next = src[at.i];
    let inner: Node[] = [],
      tf: Transform | null = null,
      ok = true;
    if (next === "}") at.i++;
    else if (next === ":") {
      at.i++;
      inner = parse(src, at, true);
      if (src[at.i] === "}") at.i++;
      else ok = false;
    } else if (next === "|" && num) {
      // (The first choice is what's put in; picking among them isn't offered.)
      const end = src.indexOf("|}", at.i + 1);
      if (end < 0) ok = false;
      else {
        inner = [
          { t: "text", text: (src.slice(at.i + 1, end).split(/(?<!\\),/)[0] || "").replace(/\\([,|\\$}])/g, "$1") },
        ];
        at.i = end + 2;
      }
    } else if (next === "/") {
      const parts: string[] = [];
      let cur = "",
        depth = 0;
      at.i++;
      for (; at.i < src.length; at.i++) {
        const ch = src[at.i];
        if (ch === "\\" && at.i + 1 < src.length) {
          cur += ch + src[++at.i];
          continue;
        }
        if (parts.length === 1 && ch === "$" && src[at.i + 1] === "{") depth++;
        if (ch === "}") {
          if (depth) depth--;
          else if (parts.length === 2) break;
        }
        if (ch === "/" && parts.length < 2 && !depth) {
          parts.push(cur);
          cur = "";
          continue;
        }
        cur += ch;
      }
      if (parts.length === 2 && src[at.i] === "}") {
        at.i++;
        tf = { re: parts[0], fmt: parts[1], flags: cur };
      } else ok = false;
    } else ok = false;
    if (!ok) {
      at.i = start + 1;
      text += c;
      continue;
    } // (not a placeholder after all: the "$" is just text)
    flush();
    out.push(
      num ? { t: "stop", n: +num[0], inner } : { t: "var", name: name![0], inner: next === ":" ? inner : null, tf },
    );
  }
  flush();
  return out;
}
