// What a snippet's variables stand for here ($TM_FILENAME, $CURRENT_YEAR, $UUID…), and the transforms that
// write a variable's value anew (${TM_FILENAME_BASE/(.*)/${1:/upcase}/}).
import type { EditorState } from "@codemirror/state";
import { fileOf } from "../shared";
import type { Transform } from "./grammar";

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
export function variable(name: string, state: EditorState | null): string | undefined {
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
export function transform(value: string, tf: Transform): string {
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
