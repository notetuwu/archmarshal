// The names the cursor is inside, from what the language server says the file holds; and what a breadcrumb's menu is.
import type { Sym } from "../lsp";

/** The protocol's kinds of name (SymbolKind, from 1), as the completion list names their glyphs. */
export const SYM_KINDS = [
  "",
  "file",
  "module",
  "module",
  "module",
  "class",
  "method",
  "property",
  "field",
  "constructor",
  "enum",
  "interface",
  "function",
  "variable",
  "constant",
  "value",
  "value",
  "value",
  "value",
  "value",
  "value",
  "value",
  "enumMember",
  "struct",
  "event",
  "operator",
  "type",
];
const before = (a: { line: number; col: number }, b: { line: number; col: number }) =>
  a.line < b.line || (a.line === b.line && a.col <= b.col);
const inside = (s: Sym, at: { line: number; col: number }) => before(s.from, at) && before(at, s.to);
/** The names the cursor is inside, outermost first, with the list each is one of. A server that gives a flat list
 *  (no nesting) is nested here by what covers what. */
export function chainAt(syms: Sym[], at: { line: number; col: number }): { sym: Sym; level: Sym[] }[] {
  const flat = syms.every((s) => !s.kids.length);
  if (flat) {
    const around = syms
      .filter((s) => inside(s, at))
      .sort((a, b) => (before(a.from, b.from) && before(b.to, a.to) ? -1 : 1));
    return around.map((sym, i) => ({
      sym,
      level:
        i === 0
          ? syms.filter((s) => !syms.some((o) => o !== s && before(o.from, s.from) && before(s.to, o.to)))
          : syms.filter(
              (s) => s !== around[i - 1] && before(around[i - 1].from, s.from) && before(s.to, around[i - 1].to),
            ),
    }));
  }
  const out: { sym: Sym; level: Sym[] }[] = [];
  let level = syms;
  for (;;) {
    const s = level.find((x) => inside(x, at));
    if (!s) return out;
    out.push({ sym: s, level });
    level = s.kids;
  }
}

export type MenuOf = { kind: "dir"; dir: string; mark?: string } | { kind: "sym"; list: Sym[]; mark: Sym };
export type Menu = { x: number; y: number } & MenuOf;
