// The rules of a code theme by scope name, as vscode-textmate's theme.ts keeps them (match.ts asks them): a level
// per part of a name, the more specific rule first, and whether the scopes around a piece have what a rule asks.

export const UNSET = -1;
export interface Entry {
  depth: number;
  parents: string[];
  style: number;
  color: string;
}
const copy = (e: Entry): Entry => ({ depth: e.depth, parents: e.parents, style: e.style, color: e.color });
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
export const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function cmpList(a: string[] | null, b: string[] | null) {
  if (!a && !b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  if (a.length !== b.length) return a.length - b.length;
  for (let i = 0; i < a.length; i++) {
    const c = cmp(a[i], b[i]);
    if (c) return c;
  }
  return 0;
}
/** The more specific rule first: the deeper scope name, then the longer names of the scopes it asks around it, then
 *  the more of those. */
function bySpecificity(a: Entry, b: Entry) {
  if (a.depth !== b.depth) return b.depth - a.depth;
  let i = 0,
    j = 0;
  for (;;) {
    if (a.parents[i] === ">") i++;
    if (b.parents[j] === ">") j++;
    if (i >= a.parents.length || j >= b.parents.length) break;
    const d = b.parents[j].length - a.parents[i].length;
    if (d) return d;
    i++;
    j++;
  }
  return b.parents.length - a.parents.length;
}
export const NONE: string[] = [];
/** The rules by scope name, a level per part of the name ("keyword" → "control" → …); a level starts as a copy of
 *  the one above it, so "keyword.control.flow" has what "keyword" says until something says otherwise. */
export class Level {
  kids: Record<string, Level> = Object.create(null);
  constructor(
    public main: Entry,
    public withParents: Entry[],
  ) {}
  insert(depth: number, scope: string, parents: string[] | null, style: number, color: string) {
    if (!scope) {
      if (!parents) {
        overwrite(this.main, depth, style, color);
        return;
      }
      for (const e of this.withParents)
        if (sameList(e.parents, parents)) {
          overwrite(e, depth, style, color);
          return;
        }
      this.withParents.push({
        depth,
        parents,
        style: style === UNSET ? this.main.style : style,
        color: color || this.main.color,
      });
      return;
    }
    const dot = scope.indexOf("."),
      head = dot < 0 ? scope : scope.slice(0, dot),
      tail = dot < 0 ? "" : scope.slice(dot + 1);
    (this.kids[head] ||= new Level(copy(this.main), this.withParents.map(copy))).insert(
      depth + 1,
      tail,
      parents,
      style,
      color,
    );
  }
  match(scope: string): Entry[] {
    if (scope) {
      const dot = scope.indexOf("."),
        head = dot < 0 ? scope : scope.slice(0, dot);
      if (head in this.kids) return this.kids[head].match(dot < 0 ? "" : scope.slice(dot + 1));
    }
    return [...this.withParents, this.main].sort(bySpecificity);
  }
}
function overwrite(e: Entry, depth: number, style: number, color: string) {
  if (e.depth <= depth) e.depth = depth;
  if (style !== UNSET) e.style = style;
  if (color) e.color = color;
}
const fits = (scope: string, pattern: string) =>
  pattern === scope || (scope.startsWith(pattern) && scope[pattern.length] === ".");
/** Whether the scopes around a piece (innermost first) have what a rule asks for, in its order. */
export function around(stack: string[], at: number, parents: string[]) {
  for (let i = 0; i < parents.length; i++) {
    let want = parents[i],
      direct = false;
    if (want === ">") {
      if (i === parents.length - 1) return false;
      want = parents[++i];
      direct = true;
    }
    while (at >= 0 && !fits(stack[at], want)) {
      if (direct) return false;
      at--;
    }
    if (at < 0) return false;
    at--;
  }
  return true;
}
