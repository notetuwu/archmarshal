// A snippet as VS Code and the language servers write it ("for (const ${1:item} of ${2:list}) {\n\t$0\n}") turned
// into what CodeMirror's snippet() takes. The grammar is TextMate's: tab stops ($1, ${1}), placeholders
// (${1:name}, which may hold more of the same), choices (${1|one,two|}), variables ($TM_FILENAME, ${NAME:default},
// with a transform: ${TM_FILENAME_BASE/(.*)/${1:/upcase}/}) and $0 for where the cursor ends up.
import type { EditorState } from "@codemirror/state";
import { fileOf } from "./shared";

type Node =
  | { t: "text"; text: string }
  | { t: "stop"; n: number; inner: Node[] }
  | { t: "var"; name: string; inner: Node[] | null; tf: Transform | null };
interface Transform {
  re: string;
  fmt: string;
  flags: string;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*/,
  DIGITS = /^\d+/;

/** Reads a snippet's text into its parts. `stopAt`: the closing brace of the placeholder we're inside ends it. */
function parse(src: string, at: { i: number }, inside: boolean): Node[] {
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

const pad = (n: number) => String(n).padStart(2, "0");
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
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

/** What a variable stands for here (undefined: not one we know). */
function variable(name: string, state: EditorState | null): string | undefined {
  const path = state?.facet(fileOf) || "",
    file = path.split("/").pop() || "";
  const d = new Date();
  const comment = () =>
    state?.languageDataAt<{ line?: string; block?: { open: string; close: string } }>(
      "commentTokens",
      state.selection.main.head,
    )[0] || {};
  switch (name) {
    case "TM_SELECTED_TEXT":
    case "SELECTION": {
      const s = state?.selection.main;
      return s && state ? state.sliceDoc(s.from, s.to) : "";
    }
    case "TM_CURRENT_LINE":
      return state ? state.doc.lineAt(state.selection.main.head).text : "";
    case "TM_CURRENT_WORD": {
      const w = state?.wordAt(state.selection.main.head);
      return w && state ? state.sliceDoc(w.from, w.to) : "";
    }
    case "TM_LINE_INDEX":
      return state ? String(state.doc.lineAt(state.selection.main.head).number - 1) : "0";
    case "TM_LINE_NUMBER":
      return state ? String(state.doc.lineAt(state.selection.main.head).number) : "1";
    case "TM_FILENAME":
      return file;
    case "TM_FILENAME_BASE":
      return file.replace(/\.[^.]*$/, "");
    case "TM_DIRECTORY":
    case "RELATIVE_DIRECTORY":
      return path.split("/").slice(0, -1).join("/");
    case "TM_FILEPATH":
    case "RELATIVE_FILEPATH":
      return path;
    case "WORKSPACE_NAME":
    case "WORKSPACE_FOLDER":
    case "CLIPBOARD":
    case "CURSOR_INDEX":
    case "CURSOR_NUMBER":
      return "";
    case "CURRENT_YEAR":
      return String(d.getFullYear());
    case "CURRENT_YEAR_SHORT":
      return String(d.getFullYear()).slice(-2);
    case "CURRENT_MONTH":
      return pad(d.getMonth() + 1);
    case "CURRENT_MONTH_NAME":
      return MONTHS[d.getMonth()];
    case "CURRENT_MONTH_NAME_SHORT":
      return MONTHS[d.getMonth()].slice(0, 3);
    case "CURRENT_DATE":
      return pad(d.getDate());
    case "CURRENT_DAY_NAME":
      return DAYS[d.getDay()];
    case "CURRENT_DAY_NAME_SHORT":
      return DAYS[d.getDay()].slice(0, 3);
    case "CURRENT_HOUR":
      return pad(d.getHours());
    case "CURRENT_MINUTE":
      return pad(d.getMinutes());
    case "CURRENT_SECOND":
      return pad(d.getSeconds());
    case "CURRENT_SECONDS_UNIX":
      return String(Math.floor(d.getTime() / 1000));
    case "CURRENT_TIMEZONE_OFFSET": {
      const o = -d.getTimezoneOffset();
      return `${o < 0 ? "-" : "+"}${pad(Math.floor(Math.abs(o) / 60))}:${pad(Math.abs(o) % 60)}`;
    }
    case "RANDOM":
      return String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
    case "RANDOM_HEX":
      return Math.floor(Math.random() * 0x1000000)
        .toString(16)
        .padStart(6, "0");
    case "UUID":
      return crypto.randomUUID ? crypto.randomUUID() : "";
    case "LINE_COMMENT":
      return comment().line || "//";
    case "BLOCK_COMMENT_START":
      return comment().block?.open || "/*";
    case "BLOCK_COMMENT_END":
      return comment().block?.close || "*/";
    default:
      return undefined;
  }
}

const CASE: Record<string, (s: string) => string> = {
  upcase: (s) => s.toUpperCase(),
  downcase: (s) => s.toLowerCase(),
  capitalize: (s) => s.charAt(0).toUpperCase() + s.slice(1),
  camelcase: (s) =>
    s.replace(/[-_\s]+(.)?/g, (_, c) => (c ? c.toUpperCase() : "")).replace(/^./, (c) => c.toLowerCase()),
  pascalcase: (s) =>
    s.replace(/[-_\s]+(.)?/g, (_, c) => (c ? c.toUpperCase() : "")).replace(/^./, (c) => c.toUpperCase()),
  snakecase: (s) =>
    s
      .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
      .replace(/[-\s]+/g, "_")
      .toLowerCase(),
  kebabcase: (s) =>
    s
      .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
      .replace(/[_\s]+/g, "-")
      .toLowerCase(),
};
/** A variable's value through its transform: what the pattern finds is written anew as the format says. */
function transform(value: string, tf: Transform): string {
  let re: RegExp;
  try {
    re = new RegExp(tf.re, tf.flags.replace(/[^gimsuy]/g, ""));
  } catch {
    return value;
  }
  return value.replace(re, (...args) => {
    const groups = args.slice(
      0,
      args.findIndex((a, i) => i > 0 && typeof a === "number"),
    );
    const g = (n: string) => String(groups[+n] ?? "");
    return tf.fmt.replace(
      /\\([\\/$}])|\$\{(\d+):\/([a-z]+)\}|\$\{(\d+):\+([^}]*)\}|\$\{(\d+):\?([^:}]*):([^}]*)\}|\$\{(\d+):-?([^}]*)\}|\$\{(\d+)\}|\$(\d+)/g,
      (_m, esc, n1, how, n2, yes, n3, a, b, n4, other, n5, n6) =>
        esc != null
          ? esc
          : n1 != null
            ? (CASE[how] || ((s: string) => s))(g(n1))
            : n2 != null
              ? g(n2)
                ? yes
                : ""
              : n3 != null
                ? g(n3)
                  ? a
                  : b
                : n4 != null
                  ? g(n4) || other
                  : g(n5 ?? n6),
    );
  });
}

/** Text as CodeMirror's snippet() reads it as itself. */
const esc = (s: string) => s.replace(/[{}]/g, "\\$&");

/** A snippet's text for CodeMirror's snippet(), as it would go in here (`state`: for the file's name, the selection
 *  and the like; without one the variables are empty). */
export function toTemplate(body: string, state: EditorState | null): string {
  const nodes = parse(body, { i: 0 }, false);
  // What stands for a variable, and the plain text of a placeholder.
  const plain = (list: Node[]): string =>
    list.map((n) => (n.t === "text" ? n.text : n.t === "stop" ? plain(n.inner) : varText(n))).join("");
  const varText = (n: Extract<Node, { t: "var" }>): string => {
    const v = variable(n.name, state);
    if (v) return n.tf ? transform(v, n.tf) : v;
    return n.inner ? plain(n.inner) : "";
  };
  // A stop written several times is the same field: each shows the text the first one with any has.
  const defaults = new Map<number, string>();
  let top = 0,
    final = false;
  const scan = (list: Node[]) => {
    for (const n of list) {
      if (n.t === "stop") {
        top = Math.max(top, n.n);
        if (n.n === 0) final = true;
        const d = plain(n.inner);
        if (d && !defaults.has(n.n)) defaults.set(n.n, d);
        scan(n.inner);
      } else if (n.t === "var" && n.inner) scan(n.inner);
    }
  };
  scan(nodes);
  let unknown = top;
  const stop = (n: number, text: string) =>
    /[{}\n\r]/.test(text) ? `${esc(text)}\${${n}}` : text ? `\${${n}:${text}}` : `\${${n}}`;
  const emit = (list: Node[]): string =>
    list
      .map((n) => {
        if (n.t === "text") return esc(n.text);
        if (n.t === "stop") return stop(n.n, defaults.get(n.n) ?? "");
        // A name that isn't a variable we know is a place to fill in, as in VS Code.
        if (variable(n.name, state) === undefined && !n.inner) return stop(++unknown, n.name);
        return esc(varText(n));
      })
      .join("");
  const out = emit(nodes);
  // The cursor ends after the snippet unless it says where.
  return !final && (top > 0 || unknown > 0) ? `${out}\${0}` : out;
}

/** A snippet's text as it reads before anything is filled in (for showing it). */
export function preview(body: string): string {
  const plain = (list: Node[]): string =>
    list
      .map((n) =>
        n.t === "text"
          ? n.text
          : n.t === "stop"
            ? plain(n.inner)
            : n.inner
              ? plain(n.inner)
              : (variable(n.name, null) ?? n.name),
      )
      .join("");
  return plain(parse(body, { i: 0 }, false));
}
