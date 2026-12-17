// The code colours (Settings → Code editor → Code colours): which theme colours the code, whether its background
// and the editor's other colours come with it, and what that means for the page. Remembered in the browser. A named
// theme's colours come from its VS Code file (codeTheme-data.ts, fetched when first needed), read as VS Code reads
// it (codeTheme-match.ts); this file turns them into the page's styles: a class per colour the code uses, the
// editor's own colours as variables, and the colours of the code blocks in the chat (CodeBlock.tsx) and of the steps'
// diffs, which follow the chosen theme too. The editor's side is codeTheme.ts.
import i18n from "i18next";
import { useSyncExternalStore } from "react";
import { kept } from "../files";
import { matcher, type Look, type Matcher, type ThemeData } from "./codeTheme-match";
import { buildOwn, cleanOwn, isDark, type OwnTheme } from "./codeTheme-own";

export interface CodeThemeChoice {
  /** The theme's id in codeTheme-data.ts; "" follows the app's own theme. */
  id: string;
  /** The theme's background and the editor's other colours come with it (else only the code's colours change). */
  surface: boolean;
}
/** The themes offered, in the order Settings shows them (their names here, so the list needs no fetch). */
export const CODE_THEMES: { id: string; name: string; kind: "dark" | "light" }[] = [
  { id: "one-dark", name: "Atom One Dark", kind: "dark" },
  { id: "one-light", name: "One Light", kind: "light" },
  { id: "github-dark", name: "GitHub Dark", kind: "dark" },
  { id: "github-light", name: "GitHub Light", kind: "light" },
  { id: "dracula", name: "Dracula", kind: "dark" },
  { id: "monokai", name: "Monokai", kind: "dark" },
  { id: "nord", name: "Nord", kind: "dark" },
  { id: "solarized-dark", name: "Solarized Dark", kind: "dark" },
  { id: "solarized-light", name: "Solarized Light", kind: "light" },
  { id: "tokyo-night", name: "Tokyo Night", kind: "dark" },
  { id: "catppuccin-mocha", name: "Catppuccin Mocha", kind: "dark" },
  { id: "dark-plus", name: "VS Code Dark+", kind: "dark" },
  { id: "light-plus", name: "VS Code Light+", kind: "light" },
];

// ---- Themes of the person's own (codeTheme-own.ts): kept in the browser, each one of the themes above with changes ----
const OWN_KEY = "code-themes-own";
let own: OwnTheme[] = (kept.get<unknown[]>(OWN_KEY, []) || [])
  .flatMap((v) => {
    const t = cleanOwn(
      v,
      CODE_THEMES.map((x) => x.id),
    );
    return t ? [t] : [];
  })
  .slice(0, 40);
export const ownThemes = () => own;
/** Whether one of the person's own is a dark theme: by its background, its own or the one it started from. */
const ownKind = (t: OwnTheme): "dark" | "light" =>
  t.ui.bg ? (isDark(t.ui.bg) ? "dark" : "light") : CODE_THEMES.find((x) => x.id === t.base)?.kind || "dark";
/** Every theme there is to choose: the ones that come with the app, then the person's own. */
export const allThemes = (): { id: string; name: string; kind: "dark" | "light"; own?: true }[] => [
  ...CODE_THEMES,
  ...own.map((t) => ({
    id: t.id,
    name: t.name.trim() || i18n.t("codeTools:themes.unnamed"),
    kind: ownKind(t),
    own: true as const,
  })),
];
export const themeName = (id: string) => allThemes().find((t) => t.id === id)?.name || i18n.t("codeTools:themes.app");

const KEY = "code-theme";
const clean = (v: Partial<CodeThemeChoice> | null): CodeThemeChoice => ({
  id:
    typeof v?.id === "string" && (CODE_THEMES.some((t) => t.id === v.id) || own.some((t) => t.id === v.id)) ? v.id : "",
  surface: v?.surface !== false,
});
let now = clean(kept.get<Partial<CodeThemeChoice> | null>(KEY, null));
let themes: Record<string, ThemeData> | null = null;
let loading: Promise<Record<string, ThemeData>> | null = null;
let failed = false;
const listeners = new Set<() => void>();
let version = 0;
const tell = () => {
  version++;
  for (const l of listeners) l();
};

/** The themes' colours, fetched once. */
export function loadThemes(): Promise<Record<string, ThemeData>> {
  if (themes) return Promise.resolve(themes);
  return (loading ||= import("./codeTheme-data").then(
    (m) => {
      themes = m.THEMES;
      failed = false;
      apply();
      tell();
      return themes;
    },
    (e) => {
      loading = null;
      failed = true;
      tell();
      throw e;
    },
  ));
}
export const codeTheme = () => now;
/** Chooses a theme or switches its background on or off; every editor and code block follows at once. */
export function setCodeTheme(next: Partial<CodeThemeChoice>) {
  now = clean({ ...now, ...next });
  kept.set(KEY, now);
  apply();
  tell();
  if (now.id && !themes) loadThemes().catch(() => {});
}
/** What Settings shows: the choice, the themes' colours once they're here, and whether fetching them failed. */
export function useCodeTheme() {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return { choice: now, themes, failed, own };
}

/** Saves one of the person's own themes (a new one, or one that changed): everything that shows it follows at once. */
export function saveOwn(t: OwnTheme) {
  const clean = cleanOwn(
    t,
    CODE_THEMES.map((x) => x.id),
  );
  if (!clean) return;
  own = own.some((x) => x.id === clean.id)
    ? own.map((x) => (x.id === clean.id ? clean : x))
    : [...own, clean].slice(0, 40);
  kept.set(OWN_KEY, own);
  matchers.delete(clean.id);
  if (now.id === clean.id) apply();
  tell();
}
/** A new theme of the person's own that starts as a copy of `from` (a theme of the app's, or one of their own). */
export function newOwn(from: string, name?: string): OwnTheme {
  const was = own.find((x) => x.id === from),
    base = was?.base || (CODE_THEMES.some((x) => x.id === from) ? from : "one-dark");
  const names = new Set(allThemes().map((x) => x.name)),
    stem = name || i18n.t("codeTools:themes.copyName", { name: was ? was.name : themeName(base) });
  let called = stem;
  for (let n = 2; names.has(called); n++) called = `${stem} ${n}`;
  const t: OwnTheme = {
    id: `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: called.slice(0, 40),
    base,
    kinds: structuredClone(was?.kinds || {}),
    ui: { ...(was?.ui || {}) },
  };
  saveOwn(t);
  return t;
}
/** Throws one of them away; when it was the one in use, the theme it started from is. */
export function removeOwn(id: string) {
  const t = own.find((x) => x.id === id);
  if (!t) return;
  own = own.filter((x) => x.id !== id);
  kept.set(OWN_KEY, own);
  matchers.delete(id);
  if (now.id === id) setCodeTheme({ id: t.base });
  else tell();
}
/** Tells when anything changes (the editors listen). */
export function onCodeTheme(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

const matchers = new Map<string, Matcher>();
export function matcherOf(id: string): Matcher | null {
  // (One of the person's own: the theme it started from, with its changes.)
  const mine = own.find((x) => x.id === id),
    from = themes?.[mine ? mine.base : id];
  const t = mine && from ? buildOwn(from, mine) : from;
  if (!t) return null;
  let m = matchers.get(id);
  if (!m) matchers.set(id, (m = matcher(t)));
  return m;
}
/** The theme the editors colour code with now (null: the app's own colours, or the theme isn't fetched yet). */
export const activeMatcher = () => (now.id ? matcherOf(now.id) : null);

// ---- A class per look ----
// Code is coloured by classes, one per colour and style it uses ("ct-3": red, italic), whatever theme it came from;
// their rules are made as they are first needed.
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

// ---- The page's styles for the chosen theme ----
const S = (s: string) =>
  s
    .split(" ")
    .map((x) => `${x}.ts`)
    .join(" ");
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
/** Puts the chosen theme on the page. */
function apply() {
  const root = document.documentElement;
  const m = activeMatcher();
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
/** How many colours brackets cycle through in the theme. */
export const bracketColours = () => activeMatcher()?.ui.brackets.length || 0;

// ---- The sample in Settings: what VS Code makes of a few lines of TypeScript (its scopes, and a bracket's depth) ----
export type SampleToken = [text: string, scopes: string, bracket?: number];
export const SAMPLE: SampleToken[][] = [
  [
    ["//", "comment.line.double-slash punctuation.definition.comment"],
    [" Count the words", "comment.line.double-slash"],
  ],
  [
    ["function", "meta.function storage.type.function"],
    [" ", "meta.function"],
    ["count", "meta.function meta.definition.function entity.name.function"],
    ["(", "meta.function meta.parameters punctuation.definition.parameters.begin", 0],
    ["text", "meta.function meta.parameters variable.parameter"],
    [":", "meta.function meta.parameters meta.type.annotation keyword.operator.type.annotation"],
    [" ", "meta.function meta.parameters meta.type.annotation"],
    ["string", "meta.function meta.parameters meta.type.annotation support.type.primitive"],
    [")", "meta.function meta.parameters punctuation.definition.parameters.end", 0],
    [" ", "meta.function"],
    ["{", "meta.function meta.block punctuation.definition.block", 0],
  ],
  [
    ["  ", "meta.function meta.block"],
    ["const", "meta.function meta.block meta.var.expr storage.type"],
    [" ", "meta.function meta.block meta.var.expr"],
    [
      "n",
      "meta.function meta.block meta.var.expr meta.var-single-variable.expr meta.definition.variable variable.other.constant",
    ],
    [" ", "meta.function meta.block meta.var.expr meta.var-single-variable.expr"],
    ["=", "meta.function meta.block meta.var.expr keyword.operator.assignment"],
    [" ", "meta.function meta.block meta.var.expr"],
    ["text", "meta.function meta.block meta.var.expr meta.function-call variable.other.object"],
    [".", "meta.function meta.block meta.var.expr meta.function-call punctuation.accessor"],
    ["split", "meta.function meta.block meta.var.expr meta.function-call entity.name.function"],
    ["(", "meta.function meta.block meta.var.expr meta.brace.round", 1],
    ['"', "meta.function meta.block meta.var.expr string.quoted.double punctuation.definition.string.begin"],
    [" ", "meta.function meta.block meta.var.expr string.quoted.double"],
    ['"', "meta.function meta.block meta.var.expr string.quoted.double punctuation.definition.string.end"],
    [")", "meta.function meta.block meta.var.expr meta.brace.round", 1],
    [".", "meta.function meta.block meta.var.expr punctuation.accessor"],
    ["length", "meta.function meta.block meta.var.expr support.variable.property"],
    [";", "meta.function meta.block punctuation.terminator.statement"],
  ],
  [
    ["  ", "meta.function meta.block"],
    ["return", "meta.function meta.block keyword.control.flow"],
    [" ", "meta.function meta.block"],
    ["n", "meta.function meta.block variable.other.readwrite"],
    [" ", "meta.function meta.block"],
    [">", "meta.function meta.block keyword.operator.relational"],
    [" ", "meta.function meta.block"],
    ["0", "meta.function meta.block constant.numeric.decimal"],
    [" ", "meta.function meta.block"],
    ["?", "meta.function meta.block keyword.operator.ternary"],
    [" ", "meta.function meta.block"],
    ["`", "meta.function meta.block string.template punctuation.definition.string.template.begin"],
    [
      "${",
      "meta.function meta.block string.template meta.template.expression punctuation.definition.template-expression.begin",
    ],
    [
      "n",
      "meta.function meta.block string.template meta.template.expression meta.embedded.line variable.other.readwrite",
    ],
    [
      "}",
      "meta.function meta.block string.template meta.template.expression punctuation.definition.template-expression.end",
    ],
    [" words", "meta.function meta.block string.template"],
    ["`", "meta.function meta.block string.template punctuation.definition.string.template.end"],
    [" ", "meta.function meta.block"],
    [":", "meta.function meta.block keyword.operator.ternary"],
    [" ", "meta.function meta.block"],
    ["null", "meta.function meta.block constant.language.null"],
    [";", "meta.function meta.block punctuation.terminator.statement"],
  ],
  [["}", "meta.function meta.block punctuation.definition.block", 0]],
];
/** A sample token's scopes as the theme reads them. */
export const sampleStack = (scopes: string) => `source.ts ${S(scopes)}`;
/** A sample token's kind in the app's own colours (for "Follow the app's theme"). */
export function sampleKind(scopes: string): string {
  const s = scopes.split(" ").pop() || "";
  if (s.startsWith("comment") || scopes.includes("comment")) return "com";
  if (/^(storage|keyword\.control)/.test(s)) return "kw";
  if (/entity\.name\.function/.test(s)) return "fn";
  if (/string|punctuation\.definition\.(string|template)/.test(scopes) && !/meta\.embedded/.test(scopes)) return "str";
  if (/constant/.test(s)) return "num";
  if (/support\.type|entity\.name\.type|variable\.parameter|support\.variable\.property/.test(s)) return "type";
  return "";
}

// The saved choice is put on the page as soon as the page starts (the chat's code blocks need it too), and again
// when the app's theme changes (the colours it falls back on).
if (now.id) loadThemes().catch(() => {});
new MutationObserver(() => {
  if (now.id && themes) apply();
}).observe(document.documentElement, { attributes: true, attributeFilter: ["data-scheme", "style", "class"] });
