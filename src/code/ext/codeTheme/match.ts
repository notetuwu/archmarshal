// Which colour a piece of code gets in a code theme, worked out the way VS Code does it, so a theme made for VS Code
// looks here as it does there. A theme is a list of rules ("keyword.control" is purple; "meta.class variable" is
// yellow); a piece of code has a stack of scopes, outermost first ("source.ts meta.var.expr.ts
// variable.other.constant.ts", made from the syntax tree by scopes.ts). For each scope of the stack the
// rule that fits it best is found (the longest name; among those, the one that asks most of the scopes around it),
// and what it says is laid over what the scopes outside it said. This is vscode-textmate's own way (its theme.ts),
// kept step for step: a shortcut here shows as a wrong colour there.
import { Level, NONE, UNSET, around, cmp, cmpList, type Entry } from "./match-rules";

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
