// Code colours of the person's own (Settings → Code editor → Code colours → Make your own): one of the themes as a
// start, with the colour and style of each kind of code (keywords, strings, comments…) and the editor's own colours
// changed as they like. A theme for VS Code has hundreds of rules, one per shade of meaning ("keyword.control.flow",
// "storage.type.function"); here each rule is said to be of one kind, by the name of what it colours, and a kind's
// colour is put on every rule of that kind. So one colour changes every keyword, whatever the theme called it, and
// what isn't changed stays exactly as the theme it started from has it.
import type { ThemeData, ThemeRule, ThemeUi } from "./codeTheme-match";

/** The editor's own colours that can be changed. */
export type UiKey = "bg" | "fg" | "selection" | "line" | "number" | "numberActive" | "cursor";
/** `name` and `about` are keys of the codeTools texts (the theme editor shows them). */
export const UI_PARTS: { key: UiKey; name: string; about?: string }[] = [
  { key: "bg", name: "themeEditor.ui.bg" },
  { key: "fg", name: "themeEditor.ui.fg", about: "themeEditor.ui.fgHint" },
  { key: "selection", name: "themeEditor.ui.selection" },
  { key: "line", name: "themeEditor.ui.line", about: "themeEditor.ui.lineHint" },
  { key: "number", name: "themeEditor.ui.number" },
  { key: "numberActive", name: "themeEditor.ui.numberActive" },
  { key: "cursor", name: "themeEditor.ui.cursor" },
];

export interface OwnLook {
  color?: string;
  /** 1 italic, 2 bold (bits); unset: as the theme it started from has it. */ style?: number;
}
export interface OwnTheme {
  id: string;
  name: string;
  /** The theme it started from (an id of codeTheme-data.ts): what isn't changed is as there. */
  base: string;
  kinds: Record<string, OwnLook>;
  ui: Partial<Record<UiKey, string>>;
}

/** A kind of code: what it's called (a key of the codeTools texts), an example, the names of what it colours in a theme's rules (a rule is of the
 *  kind whose name its own starts with; the longest wins), the rules added for it when the theme has none, and a
 *  piece of code of the kind as a theme sees it (to show the colour it has now). */
export interface Kind {
  id: string;
  name: string;
  eg: string;
  scopes: string[];
  roots: string;
  stack: string;
}
const ts = (s: string) =>
  `source.ts ${s
    .split(" ")
    .map((x) => `${x}.ts`)
    .join(" ")}`;
export const KINDS: Kind[] = [
  {
    id: "kw",
    name: "themeEditor.kind.kw",
    eg: "if return const class",
    scopes: [
      "keyword",
      "storage",
      "keyword.operator.new",
      "keyword.operator.expression",
      "keyword.operator.delete",
      "keyword.operator.instanceof",
      "keyword.operator.typeof",
      "keyword.operator.void",
      "keyword.operator.in",
      "keyword.operator.of",
    ],
    roots:
      "keyword.control, keyword.other, storage.type, storage.modifier, keyword.operator.new, keyword.operator.expression",
    stack: ts("keyword.control.flow"),
  },
  {
    id: "fn",
    name: "themeEditor.kind.fn",
    eg: "greet() test()",
    scopes: [
      "entity.name.function",
      "support.function",
      "variable.function",
      "meta.function-call",
      "entity.name.method",
    ],
    roots: "entity.name.function, support.function, variable.function",
    stack: ts("meta.function-call entity.name.function"),
  },
  {
    id: "type",
    name: "themeEditor.kind.type",
    eg: "User Greeter string",
    scopes: [
      "entity.name.type",
      "entity.name.class",
      "entity.name.namespace",
      "entity.other.inherited-class",
      "support.class",
      "support.type",
      "entity.name.struct",
      "entity.name.enum",
      "entity.name.interface",
    ],
    roots:
      "entity.name.type, entity.name.class, entity.other.inherited-class, support.class, support.type.primitive, support.type.builtin",
    stack: ts("meta.type.annotation entity.name.type"),
  },
  {
    id: "vari",
    name: "themeEditor.kind.vari",
    eg: "user total",
    scopes: ["variable"],
    roots: "variable.other.readwrite, variable.other.object",
    stack: ts("variable.other.readwrite"),
  },
  {
    id: "param",
    name: "themeEditor.kind.param",
    eg: "(user, options)",
    scopes: ["variable.parameter"],
    roots: "variable.parameter",
    stack: ts("meta.parameters variable.parameter"),
  },
  {
    id: "prop",
    name: "themeEditor.kind.prop",
    eg: 'user.name  "key":',
    scopes: [
      "variable.other.property",
      "variable.other.object.property",
      "variable.other.member",
      "variable.object.property",
      "support.variable.property",
      "meta.object-literal.key",
      "support.type.property-name",
      "meta.property-name",
    ],
    roots:
      "variable.other.property, variable.object.property, support.variable.property, meta.object-literal.key, support.type.property-name",
    stack: ts("variable.other.property"),
  },
  {
    id: "const",
    name: "themeEditor.kind.const",
    eg: "LIMIT Color.Red",
    scopes: ["constant", "variable.other.constant", "variable.other.enummember", "support.constant"],
    roots: "variable.other.constant, variable.other.enummember, support.constant",
    stack: ts("variable.other.constant"),
  },
  {
    id: "self",
    name: "themeEditor.kind.self",
    eg: "this self super",
    scopes: ["variable.language"],
    roots: "variable.language",
    stack: ts("variable.language.this"),
  },
  {
    id: "str",
    name: "themeEditor.kind.str",
    eg: "\"text\" 'text'",
    scopes: ["string", "punctuation.definition.string"],
    roots: "string",
    stack: ts("string.quoted.double"),
  },
  {
    id: "esc",
    name: "themeEditor.kind.esc",
    eg: "\\n \\t \\u00e9",
    scopes: ["constant.character.escape", "constant.character"],
    roots: "constant.character.escape",
    stack: ts("string.quoted.double constant.character.escape"),
  },
  {
    id: "re",
    name: "themeEditor.kind.re",
    eg: "/^\\s*$/",
    scopes: [
      "string.regexp",
      "constant.other.character-class",
      "keyword.operator.quantifier.regexp",
      "keyword.control.anchor.regexp",
      "keyword.operator.or.regexp",
      "constant.character.escape.backslash.regexp",
    ],
    roots: "string.regexp",
    stack: ts("string.regexp"),
  },
  {
    id: "num",
    name: "themeEditor.kind.num",
    eg: "42 3.14 0xff",
    scopes: ["constant.numeric", "keyword.other.unit"],
    roots: "constant.numeric",
    stack: ts("constant.numeric.decimal"),
  },
  {
    id: "lit",
    name: "themeEditor.kind.lit",
    eg: "true null undefined",
    scopes: ["constant.language"],
    roots: "constant.language",
    stack: ts("constant.language.boolean.true"),
  },
  {
    id: "com",
    name: "themeEditor.kind.com",
    eg: "// a note",
    scopes: ["comment", "punctuation.definition.comment"],
    roots: "comment, punctuation.definition.comment",
    stack: ts("comment.line.double-slash"),
  },
  {
    id: "op",
    name: "themeEditor.kind.op",
    eg: "= + => &&",
    scopes: ["keyword.operator", "storage.type.function.arrow"],
    roots: "keyword.operator",
    stack: ts("keyword.operator.assignment"),
  },
  {
    id: "punct",
    name: "themeEditor.kind.punct",
    eg: "; , . { }",
    scopes: ["punctuation", "meta.brace"],
    roots: "punctuation, meta.brace",
    stack: ts("punctuation.terminator.statement"),
  },
  {
    id: "tag",
    name: "themeEditor.kind.tag",
    eg: "<div> <Button>",
    scopes: ["entity.name.tag", "support.class.component"],
    roots: "entity.name.tag",
    stack: "text.html.basic meta.tag.html entity.name.tag.html",
  },
  {
    id: "attr",
    name: "themeEditor.kind.attr",
    eg: "class= href=",
    scopes: ["entity.other.attribute-name"],
    roots: "entity.other.attribute-name",
    stack: "text.html.basic meta.tag.html meta.attribute.html entity.other.attribute-name.html",
  },
  {
    id: "heading",
    name: "themeEditor.kind.heading",
    eg: "# In Markdown",
    scopes: ["markup.heading", "entity.name.section"],
    roots: "markup.heading, entity.name.section",
    stack: "text.html.markdown markup.heading.markdown heading.1.markdown entity.name.section.markdown",
  },
];
const BY_SCOPE: [string, string][] = KINDS.flatMap((k) => k.scopes.map((s): [string, string] => [s, k.id])).sort(
  (a, b) => b[0].length - a[0].length,
);

/** The kind a name in a theme's rule is of ("keyword.control.flow.ts" is a keyword), "" when it's none of them. For
 *  "a b" (b inside a) it's what b is. */
export function kindOf(selector: string): string {
  const name = selector.trim().split(/\s+/).pop() || "";
  for (const [scope, kind] of BY_SCOPE) if (name === scope || name.startsWith(`${scope}.`)) return kind;
  return "";
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
/** A colour as typed, when it is one ("#abc", "#aabbcc", with or without how see-through it is): in full, upper case. */
export function hex(raw: unknown): string {
  const v = typeof raw === "string" ? raw.trim() : "";
  if (!HEX.test(v)) return "";
  const d = v.slice(1);
  return `#${d.length <= 4 ? [...d].map((c) => c + c).join("") : d}`.toUpperCase();
}
/** Whether a background is a dark one (so the theme is a dark theme). */
export function isDark(bg: string): boolean {
  const h = hex(bg).slice(1, 7);
  if (!h) return true;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
}

/** A saved theme as it may be, or null when it's none. */
export function cleanOwn(v: any, bases: string[]): OwnTheme | null {
  if (!v || typeof v.id !== "string" || !/^own-[\w-]{1,40}$/.test(v.id) || !bases.includes(v.base)) return null;
  const kinds: OwnTheme["kinds"] = {},
    ui: OwnTheme["ui"] = {};
  for (const k of KINDS) {
    const o = v.kinds?.[k.id],
      color = hex(o?.color),
      style = Number.isInteger(o?.style) && o.style >= 0 && o.style <= 3 ? o.style : undefined;
    if (color || style !== undefined)
      kinds[k.id] = { ...(color ? { color } : {}), ...(style !== undefined ? { style } : {}) };
  }
  for (const p of UI_PARTS) {
    const c = hex(v.ui?.[p.key]);
    if (c) ui[p.key] = c;
  }
  // (Its name as it's typed, spaces and all, even none: what's shown for a theme without a name is the store's matter.)
  return {
    id: v.id,
    name: String(v.name ?? "")
      .replace(/\s+/g, " ")
      .slice(0, 40),
    base: v.base,
    kinds,
    ui,
  };
}

/** The theme as the editor reads it: the one it started from, each of its rules given its kind's own colour and
 *  style where one was chosen. A kind the theme has no rule for gets one, before the theme's own (so a narrower rule
 *  of the theme still wins where it's of another kind). */
export function buildOwn(base: ThemeData, own: OwnTheme): ThemeData {
  const rules: ThemeRule[] = [];
  for (const k of KINDS) {
    const o = own.kinds[k.id];
    if (o && (o.color || o.style !== undefined))
      rules.push(o.style !== undefined ? [k.roots, o.color || "", o.style] : [k.roots, o.color || ""]);
  }
  for (const [scopes, color, style] of base.rules) {
    // (A rule for several things is taken apart, since they may be of different kinds.)
    for (const one of scopes.split(",")) {
      const o = own.kinds[kindOf(one)];
      const c = o?.color || color,
        s = o?.style !== undefined ? o.style : style;
      rules.push(s === undefined ? [one.trim(), c] : [one.trim(), c, s]);
    }
  }
  const ui: ThemeUi = { ...base.ui, ...own.ui };
  return { name: own.name, kind: isDark(ui.bg) ? "dark" : "light", source: `${base.name}, changed`, ui, rules };
}

/** A few lines that have every kind of code in them, for the editor of a theme: each piece with what a theme sees it
 *  as (TypeScript's names, without the ".ts"; a whole stack when it's another language's). */
export type OwnToken = [text: string, scopes?: string, stack?: string];
const P = "punctuation.terminator.statement",
  B = "punctuation.definition.block",
  R = "meta.brace.round",
  A = "punctuation.accessor",
  ASSIGN = "keyword.operator.assignment";
export const OWN_SAMPLE: OwnToken[][] = [
  [["// Greets everyone on the list", "comment.line.double-slash"]],
  [
    ["import", "keyword.control.import"],
    [" { ", B],
    ["readFile", "variable.other.readwrite.alias"],
    [" } ", B],
    ["from", "keyword.control.from"],
    [" "],
    ['"node:fs"', "string.quoted.double"],
    [";", P],
  ],
  [
    ["const", "storage.type"],
    [" "],
    ["LIMIT", "meta.definition.variable variable.other.constant"],
    [" "],
    ["=", ASSIGN],
    [" "],
    ["3", "constant.numeric.decimal"],
    [";", P],
  ],
  [],
  [
    ["class", "storage.type.class"],
    [" "],
    ["Greeter", "meta.class entity.name.type.class"],
    [" "],
    ["extends", "storage.modifier"],
    [" "],
    ["Base", "meta.class entity.other.inherited-class"],
    [" {", B],
  ],
  [
    ["  "],
    ["count", "meta.definition.property variable.object.property"],
    [" "],
    ["=", ASSIGN],
    [" "],
    ["0", "constant.numeric.decimal"],
    [";", P],
  ],
  [
    ["  "],
    ["greet", "meta.definition.method entity.name.function"],
    ["(", R],
    ["user", "meta.parameters variable.parameter"],
    [":", "keyword.operator.type.annotation"],
    [" "],
    ["User", "meta.type.annotation entity.name.type"],
    [")", R],
    [":", "keyword.operator.type.annotation"],
    [" "],
    ["string", "meta.type.annotation support.type.primitive"],
    [" {", B],
  ],
  [
    ["    "],
    ["if", "keyword.control.conditional"],
    [" (", R],
    ["!", "keyword.operator.logical"],
    ["user", "variable.other.object"],
    [".", A],
    ["name", "variable.other.property"],
    [")", R],
    [" "],
    ["return", "keyword.control.flow"],
    [" "],
    ["null", "constant.language.null"],
    [";", P],
  ],
  [
    ["    "],
    ["const", "storage.type"],
    [" "],
    ["ok", "meta.definition.variable variable.other.constant"],
    [" "],
    ["=", ASSIGN],
    [" "],
    ["/^\\w+$/", "string.regexp"],
    [".", A],
    ["test", "meta.function-call entity.name.function"],
    ["(", R],
    ["user", "variable.other.object"],
    [".", A],
    ["name", "variable.other.property"],
    [")", R],
    [";", P],
  ],
  [
    ["    "],
    ["this", "variable.language.this"],
    [".", A],
    ["count", "variable.other.property"],
    [" "],
    ["+=", "keyword.operator.assignment.compound"],
    [" "],
    ["1", "constant.numeric.decimal"],
    [";", P],
  ],
  [
    ["    "],
    ["return", "keyword.control.flow"],
    [" "],
    ["`Hello, ", "string.template"],
    ["${", "string.template punctuation.definition.template-expression.begin"],
    ["user", "string.template meta.template.expression variable.other.object"],
    [".", "string.template meta.template.expression punctuation.accessor"],
    ["name", "string.template meta.template.expression variable.other.property"],
    ["}", "string.template punctuation.definition.template-expression.end"],
    ["!", "string.template"],
    ["\\n", "string.template constant.character.escape"],
    ["`", "string.template"],
    [";", P],
  ],
  [["  }", B]],
  [["}", B]],
  [],
  [
    ["<", "", "text.html.basic meta.tag.html punctuation.definition.tag.begin.html"],
    ["h1", "", "text.html.basic meta.tag.html entity.name.tag.html"],
    [" "],
    ["class", "", "text.html.basic meta.tag.html meta.attribute.html entity.other.attribute-name.html"],
    ["=", "", "text.html.basic meta.tag.html meta.attribute.html punctuation.separator.key-value.html"],
    ['"title"', "", "text.html.basic meta.tag.html meta.attribute.html string.quoted.double.html"],
    [">", "", "text.html.basic meta.tag.html punctuation.definition.tag.end.html"],
    ["Hello", "", "text.html.basic"],
    ["</", "", "text.html.basic meta.tag.html punctuation.definition.tag.begin.html"],
    ["h1", "", "text.html.basic meta.tag.html entity.name.tag.html"],
    [">", "", "text.html.basic meta.tag.html punctuation.definition.tag.end.html"],
  ],
];
/** A piece of the sample as a theme reads it, and the kind it is. */
export const ownStack = (t: OwnToken) => t[2] || (t[1] ? ts(t[1]) : "source.ts");
export const ownKindOf = (t: OwnToken) => kindOf((t[2] || t[1] || "").replace(/\.(html|ts)$/, ""));
