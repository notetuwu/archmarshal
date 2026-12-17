// The code the question box is about, found where it opens (a selection, a function or a line).
import type { EditorState } from "@codemirror/state";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import type { Kind } from "./helpers";

/** What "this" is: what's selected; without a selection the function the cursor is in (when it's not a big one), else
 *  the cursor's line. */
const FN =
  /^(ArrowFunction|Lambda\w*|(Function|Method|Constructor|Func)(Declaration|Definition|Expression|Item|Decl|Def|Literal))$/;
const NAME =
  /^(VariableDefinition|PropertyDefinition|PropertyName|Identifier|Name|VariableName|BoundIdentifier|FieldIdentifier|TypeIdentifier)$/;
function nameIn(n: SyntaxNode, st: EditorState): string {
  for (let c = n.firstChild; c; c = c.nextSibling)
    if (NAME.test(c.type.name) && c.to - c.from <= 60) return st.sliceDoc(c.from, c.to);
  return "";
}
export function aboutHere(st: EditorState): { kind: Kind; from: number; to: number; name: string } {
  const sel = st.selection.main,
    doc = st.doc;
  if (!sel.empty) {
    let to = sel.to;
    if (to > sel.from && doc.lineAt(to).from === to) to--;
    return { kind: "selection", from: sel.from, to, name: "" };
  }
  for (let n: SyntaxNode | null = syntaxTree(st).resolveInner(sel.head, 1); n; n = n.parent) {
    if (!FN.test(n.type.name)) continue;
    // (`const f = () => …` is the whole statement, with its name.)
    let node = n;
    if (
      /^(ArrowFunction|FunctionExpression)$/.test(n.type.name) &&
      n.parent &&
      /^VariableDeclaration$/.test(n.parent.type.name)
    )
      node = n.parent;
    const a = doc.lineAt(node.from),
      b = doc.lineAt(node.to);
    if (b.number === a.number) continue;
    if (b.number - a.number > 200) break;
    return { kind: "function", from: a.from, to: b.to, name: nameIn(node, st) || nameIn(n, st) };
  }
  const line = doc.lineAt(sel.head);
  return { kind: "line", from: line.from, to: line.to, name: "" };
}
