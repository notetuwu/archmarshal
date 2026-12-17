// The page's styles for the chosen code theme: the editor's own colours as variables, the app's --code-* colours,
// and the colours of the chat's code blocks (highlight.js) and of the steps' diffs, which follow the theme too.
import type { Matcher } from "./match";
import type { CodeThemeChoice } from "./list";
import { S } from "./ts-scopes";

/** Kinds of code as a VS Code theme sees them, for the parts that only know kinds: the chat's code blocks (their
 *  highlight.js classes), and the app's --code-* colours (the side bar's icons, the steps' diffs). */
const KINDS: Record<string, string> = {
  kw: `source.ts ${S("keyword.control.flow")}`,
  storage: `source.ts ${S("meta.var.expr storage.type")}`,
  str: `source.ts ${S("string.quoted.double")}`,
  num: `source.ts ${S("constant.numeric.decimal")}`,
  lit: `source.ts ${S("constant.language.boolean.true")}`,
  fn: `source.ts ${S("meta.function-call entity.name.function")}`,
  fnDef: `source.ts ${S("meta.function meta.definition.function entity.name.function")}`,
  type: `source.ts ${S("meta.type.annotation entity.name.type")}`,
  prim: `source.ts ${S("meta.type.annotation support.type.primitive")}`,
  cls: `source.ts ${S("meta.class entity.name.type.class")}`,
  builtin: `source.ts ${S("support.class.builtin")}`,
  com: `source.ts ${S("comment.line.double-slash")}`,
  re: `source.ts ${S("string.regexp")}`,
  op: `source.ts ${S("keyword.operator.assignment")}`,
  param: `source.ts ${S("meta.parameters variable.parameter")}`,
  vari: `source.ts ${S("variable.other.readwrite")}`,
  prop: `source.ts ${S("variable.other.property")}`,
  key: "source.json meta.structure.dictionary.json string.json support.type.property-name.json",
  cssProp: "source.css meta.property-list.css meta.property-name.css support.type.property-name.css",
  cssClass: "source.css meta.selector.css entity.other.attribute-name.class.css",
  cssId: "source.css meta.selector.css entity.other.attribute-name.id.css",
  cssTag: "source.css meta.selector.css entity.name.tag.css",
  tag: "text.html.basic meta.tag.html entity.name.tag.html",
  attr: "text.html.basic meta.tag.html meta.attribute.html entity.other.attribute-name.html",
  heading: "text.html.markdown markup.heading.markdown heading.1.markdown entity.name.section.markdown",
  link: "text.html.markdown meta.paragraph.markdown meta.link.inline.markdown markup.underline.link.markdown",
  code: "text.html.markdown meta.paragraph.markdown markup.inline.raw.string.markdown",
  quote: "text.html.markdown markup.quote.markdown",
  bullet: "text.html.markdown markup.list.unnumbered.markdown punctuation.definition.list.begin.markdown",
  added: "source.diff markup.inserted.diff",
  deleted: "source.diff markup.deleted.diff",
  meta: `source.ts ${S("meta.decorator punctuation.decorator")}`,
};
/** highlight.js's classes (the chat's code blocks), and the kind each is. */
const HLJS: [string, string][] = [
  ["keyword", "kw"],
  ["built_in", "builtin"],
  ["type", "prim"],
  ["literal", "lit"],
  ["number", "num"],
  ["string", "str"],
  ["regexp", "re"],
  ["title", "fnDef"],
  ["title.function_", "fn"],
  ["title.class_", "cls"],
  ["title.class_.inherited__", "cls"],
  ["params", "param"],
  ["comment", "com"],
  ["doctag", "kw"],
  ["meta", "meta"],
  ["variable", "vari"],
  ["variable.language_", "kw"],
  ["property", "prop"],
  ["operator", "op"],
  ["attr", "key"],
  ["attribute", "cssProp"],
  ["selector-class", "cssClass"],
  ["selector-id", "cssId"],
  ["selector-tag", "cssTag"],
  ["selector-pseudo", "cssClass"],
  ["name", "tag"],
  ["tag", "tag"],
  ["section", "heading"],
  ["link", "link"],
  ["code", "code"],
  ["quote", "quote"],
  ["bullet", "bullet"],
  ["symbol", "lit"],
  ["template-variable", "vari"],
  ["addition", "added"],
  ["deletion", "deleted"],
  ["subst", ""],
  ["punctuation", ""],
];
let themeStyle: HTMLStyleElement | null = null;
/** Puts the chosen theme on the page (`m` null: the app's own colours). */
export function applyTheme(m: Matcher | null, now: CodeThemeChoice) {
  const root = document.documentElement;
  if (!m) {
    delete root.dataset.codeTheme;
    delete root.dataset.codeSurface;
    if (themeStyle) themeStyle.textContent = "";
    return;
  }
  // The app's own code colours, for the card that follows them (read with the code theme put aside for a moment).
  delete root.dataset.codeTheme;
  const cs = getComputedStyle(root);
  const app = ["kw", "str", "num", "fn", "type", "com"]
    .map((k): [string, string] => [`--app-code-${k}`, cs.getPropertyValue(`--code-${k}`).trim()])
    .filter(([, v]) => v);
  root.dataset.codeTheme = now.id;
  if (now.surface) root.dataset.codeSurface = m.kind;
  else delete root.dataset.codeSurface;
  const u = m.ui,
    dark = m.kind === "dark";
  const look = (k: string) => (KINDS[k] ? m.look(KINDS[k]) : { color: "", style: 0 });
  const ink = (k: string) => look(k).color || u.fg;
  const vars: [string, string][] = [
    ["--ct-bg", u.bg],
    ["--ct-fg", u.fg],
    ["--ct-sel", u.selection],
    ["--ct-sel-blur", u.selectionInactive || `color-mix(in srgb, ${u.selection} 50%, transparent)`],
    ["--ct-sel-match", u.selectionMatch || (dark ? "#ADD6FF26" : "#ADD6FF80")],
    ["--ct-line", u.line || "transparent"],
    ["--ct-line-border", u.lineBorder || "transparent"],
    ["--ct-num", u.number],
    ["--ct-num-on", u.numberActive],
    ["--ct-cursor", u.cursor],
    ["--ct-bracket-bg", u.bracketBg],
    ["--ct-bracket-border", u.bracketBorder || "transparent"],
    ["--ct-find", u.find],
    ["--ct-find-other", u.findOther],
    ["--ct-find-border", u.findBorder || "transparent"],
    ["--ct-find-other-border", u.findOtherBorder || "transparent"],
    ["--ct-br-bad", u.bracketBad],
    ...u.brackets.map((c, i): [string, string] => [`--ct-br${i}`, c]),
    ...app,
  ];
  // The app's own code colours (--code-*), so what uses them follows too. The code blocks always do, as the editor
  // does. The rest (the side bar's icons, the steps' diffs, the editor's tooltips) sits on the app's own surfaces, so
  // it follows only a theme made for the same scheme: a light theme's colours would be hard to read on a dark page.
  const code: [string, string][] = [
    ["--code-kw", ink("kw")],
    ["--code-str", ink("str")],
    ["--code-num", ink("num")],
    ["--code-fn", ink("fn")],
    ["--code-type", ink("type")],
    ["--code-com", ink("com")],
  ];
  const fits = m.kind === (root.dataset.scheme === "light" ? "light" : "dark");
  const decl = (v: [string, string][]) => v.map(([k, x]) => `${k}: ${x};`).join(" ");
  let css = `:root[data-code-theme] { ${decl(vars)} }\n:root[data-code-theme] ${fits ? "" : ".codeblock "}{ ${decl(code)} }\n`;
  const where = fits ? ":is(.codeblock, .steps-diff)" : ".codeblock";
  for (const [cls, kind] of HLJS) {
    const sel = cls
      .split(".")
      .map((c) => `.hljs-${c}`)
      .join("")
      .replace(/\.hljs-(\w+_)/g, ".$1");
    const l = kind ? look(kind) : { color: "", style: 0 };
    css += `:root[data-code-theme] ${where} ${sel} { color: ${l.color || "inherit"}; font-style: ${l.style & 1 ? "italic" : "normal"}; font-weight: ${l.style & 2 ? 700 : "inherit"}; }\n`;
  }
  if (!themeStyle) {
    themeStyle = document.createElement("style");
    themeStyle.id = "code-theme";
    document.head.appendChild(themeStyle);
  }
  themeStyle.textContent = css;
}
