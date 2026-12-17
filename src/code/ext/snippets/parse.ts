// A snippet as VS Code and the language servers write it ("for (const ${1:item} of ${2:list}) {\n\t$0\n}") turned
// into what CodeMirror's snippet() takes. The grammar is TextMate's: tab stops ($1, ${1}), placeholders
// (${1:name}, which may hold more of the same), choices (${1|one,two|}), variables ($TM_FILENAME, ${NAME:default},
// with a transform: ${TM_FILENAME_BASE/(.*)/${1:/upcase}/}) and $0 for where the cursor ends up.
import type { EditorState } from "@codemirror/state";
import { parse, type Node } from "./grammar";
import { transform, variable } from "./variables";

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
