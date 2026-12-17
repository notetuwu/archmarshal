// Code is coloured by classes, one per colour and style it uses ("ct-3": red, italic), whatever theme it came from;
// their rules are made as they are first needed, in a style sheet of their own.
import type { Look } from "./match";

const looks = new Map<string, string>();
let sheet: CSSStyleSheet | null = null;
const STYLES = [
  "font-style: italic",
  "font-weight: 700",
  "text-decoration: underline",
  "text-decoration: line-through",
];
function lookRule(l: Look) {
  const bits = [l.color ? `color: ${l.color}` : "", ...STYLES.map((s, i) => (l.style & (1 << i) ? s : ""))];
  if (l.style & 4 && l.style & 8) bits.push("text-decoration: underline line-through");
  return bits.filter(Boolean).join("; ");
}
/** The class for a look ("" for the plain look, which needs none). */
export function classOf(l: Look): string {
  if (!l.color && !l.style) return "";
  const key = `${l.color}|${l.style}`;
  let c = looks.get(key);
  if (c) return c;
  c = `ct-${looks.size}`;
  looks.set(key, c);
  if (!sheet) {
    const el = document.createElement("style");
    el.id = "code-theme-looks";
    document.head.appendChild(el);
    sheet = el.sheet;
  }
  // (Above the app's own .tok-* colours, which a code theme puts aside: codetheme.css.)
  sheet?.insertRule(`.cm-editor.ct-on .cm-content .${c} { ${lookRule(l)} }`, sheet.cssRules.length);
  return c;
}
