// Which colour a piece of code gets in a code theme, worked out the way VS Code does it, so a theme made for VS Code
// looks here as it does there. A theme is a list of rules ("keyword.control" is purple; "meta.class variable" is
// yellow); a piece of code has a stack of scopes, outermost first ("source.ts meta.var.expr.ts
// variable.other.constant.ts", made from the syntax tree by codeTheme-scopes.ts). For each scope of the stack the
// rule that fits it best is found (the longest name; among those, the one that asks most of the scopes around it),
// and what it says is laid over what the scopes outside it said. This is vscode-textmate's own way (its theme.ts),
// kept step for step: a shortcut here shows as a wrong colour there.

/** A rule as the theme file has it: the scopes it's for (several with commas between; "a b" is b inside a), its
 *  colour ("" for none), and its style when it sets one (1 italic, 2 bold, 4 underlined, 8 struck through; 0 none). */
export type ThemeRule = [scopes: string, color: string, style?: number];
/** The editor's own colours in a theme ("" where the theme has none and VS Code shows nothing). */
export interface ThemeUi {
  bg: string;
  fg: string;
  selection: string;
  selectionInactive: string;
  selectionMatch: string;
  line: string;
  lineBorder: string;
  number: string;
  numberActive: string;
  cursor: string;
  bracketBg: string;
  bracketBorder: string;
  find: string;
  findOther: string;
  findBorder: string;
  findOtherBorder: string;
  guide: string;
  guideActive: string;
  whitespace: string;
  /** The colours brackets get by how deep they are, and the one for a bracket without a partner. */
  brackets: string[];
  bracketBad: string;
}
export interface ThemeData {
  name: string;
  kind: "dark" | "light";
  source: string;
  ui: ThemeUi;
  rules: ThemeRule[];
}
/** What a piece of code looks like: its colour ("" for the editor's own) and its style (the bits above). */
export interface Look {
  color: string;
  style: number;
}

const UNSET = -1;
interface Entry {
  depth: number;
  parents: string[];
  style: number;
  color: string;
}
const copy = (e: Entry): Entry => ({ depth: e.depth, parents: e.parents, style: e.style, color: e.color });
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function cmpList(a: string[] | null, b: string[] | null) {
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
const NONE: string[] = [];
/** The rules by scope name, a level per part of the name ("keyword" → "control" → …); a level starts as a copy of
 *  the one above it, so "keyword.control.flow" has what "keyword" says until something says otherwise. */
class Level {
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
function around(stack: string[], at: number, parents: string[]) {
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

export interface Matcher {
  look(stack: string): Look;
  ui: ThemeUi;
  kind: "dark" | "light";
}
/** A theme, ready to be asked what a stack of scopes looks like. */
export function matcher(theme: ThemeData): Matcher {
  const parsed: { scope: string; parents: string[] | null; index: number; style: number; color: string }[] = [];
  theme.rules.forEach(([scopes, color, style], index) => {
    for (const one of scopes.split(",")) {
      const parts = one.trim().split(" "),
        scope = parts[parts.length - 1];
      parsed.push({
        scope,
        parents: parts.length > 1 ? parts.slice(0, -1).reverse() : null,
        index,
        style: style ?? UNSET,
        color,
      });
    }
  });
  parsed.sort((a, b) => cmp(a.scope, b.scope) || cmpList(a.parents, b.parents) || a.index - b.index);
  const base: Look = { color: "", style: 0 };
  while (parsed.length && parsed[0].scope === "") {
    const r = parsed.shift()!;
    if (r.style !== UNSET) base.style = r.style;
    if (r.color) base.color = r.color;
  }
  const root = new Level({ depth: 0, parents: NONE, style: UNSET, color: "" }, []);
  for (const r of parsed) root.insert(0, r.scope, r.parents, r.style, r.color);
  const byScope = new Map<string, Entry[]>(),
    byStack = new Map<string, Look>();
  const rulesOf = (scope: string) => {
    let r = byScope.get(scope);
    if (!r) byScope.set(scope, (r = root.match(scope)));
    return r;
  };
  return {
    ui: theme.ui,
    kind: theme.kind,
    look(stack) {
      const had = byStack.get(stack);
      if (had) return had;
      const scopes = stack.split(" ");
      let color = base.color,
        style = base.style;
      for (let i = 0; i < scopes.length; i++) {
        const rule = rulesOf(scopes[i]).find((e) => around(scopes, i - 1, e.parents));
        if (!rule) continue;
        if (rule.style !== UNSET) style = rule.style;
        if (rule.color) color = rule.color;
      }
      // (The editor's own text colour is "no colour": where the editor keeps the app's surface, such code is the app's ink.)
      const look = { color: color.toUpperCase() === theme.ui.fg.toUpperCase() ? "" : color, style };
      byStack.set(stack, look);
      return look;
    },
  };
}
