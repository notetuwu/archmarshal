// The snippets that come with the editor, in sets (JavaScript and TypeScript, React, Python…) that each go with some
// languages, in VS Code's format (what's typed, what's put in, what it is). The JavaScript and TypeScript ones have
// the prefixes VS Code's own have ("function", "for", "trycatch", "settimeout", "#region"…), so the same keys give
// the same code; some have a second, shorter prefix of ours as well. A tab in a body is one step of the file's own
// indentation. A set, or one snippet of it, can be switched off (Settings → Code editor → Snippets → Built in).
import i18n from "i18next";
import { C, CPP, CSS, GO, HTML, JS, JSON_, MD, PY, REACT, RUST, SHELL, TS, type Rows } from "./builtin-rows";

export interface SnippetDef {
  /** What's typed to get it. */
  prefix: string;
  /** What's put in, with its tab stops ($1, ${1:name}, $0). */
  body: string;
  /** What it is. A built-in one's is a key of the codeTools texts: `describe` gives the words. */
  description: string;
  /** Where it's from: the editor, the person's own, the folder's .vscode, or a pack from Open VSX. */
  from: "built-in" | "yours" | "folder" | "pack";
  /** The name it has in its file (the person's own and the folder's). */
  name?: string;
  /** A built-in one's set and its own id in it ("js:function"), by which it's switched off. */
  set?: string;
  id?: string;
  /** All its prefixes (a built-in one may have two). */
  prefixes?: string[];
  /** The pack it's from. */
  pack?: { id: string; title: string };
}

/** A set of built-in snippets: its id (kept when it's switched off), its name (a key of the codeTools texts: `setName`
 *  gives the words), and the languages it's for. */
export interface SnippetSet {
  id: string;
  name: string;
  langs: string[];
  list: SnippetDef[];
}
/** A snippet's description in the language shown. */
export const describe = (d: SnippetDef) =>
  d.from === "built-in" ? i18n.t(d.description, { ns: "codeTools" }) : d.description;
/** A built-in set's name in the language shown. */
export const setName = (s: SnippetSet) => i18n.t(s.name, { ns: "codeTools" });
/** Each snippet of a set, once for each prefix it has (all of them share the set's id for it: its first prefix). */
const set = (id: string, name: string, langs: string[], rows: Rows): SnippetSet => ({
  id,
  name,
  langs,
  list: rows.flatMap(([p, description, body]) => {
    const prefixes = Array.isArray(p) ? p : [p];
    return prefixes.map((prefix) => ({
      prefix,
      description,
      body,
      from: "built-in" as const,
      set: id,
      id: `${id}:${prefixes[0]}`,
      prefixes,
    }));
  }),
});
const JS_LANGS = ["javascript", "javascriptreact", "typescript", "typescriptreact"];
/** The built-in sets, in the order Settings shows them. */
export const SETS: SnippetSet[] = [
  set("js", "snippetSets.js", JS_LANGS, JS),
  set("ts", "snippetSets.ts", ["typescript", "typescriptreact"], TS),
  set("react", "snippetSets.react", ["javascriptreact", "typescriptreact"], REACT),
  set("python", "snippetSets.python", ["python"], PY),
  set("html", "snippetSets.html", ["html"], HTML),
  set("css", "snippetSets.css", ["css", "scss", "less"], CSS),
  set("rust", "snippetSets.rust", ["rust"], RUST),
  set("go", "snippetSets.go", ["go"], GO),
  set("c", "snippetSets.c", ["c", "cpp"], C),
  set("cpp", "snippetSets.cpp", ["cpp"], CPP),
  set("json", "snippetSets.json", ["json", "jsonc"], JSON_),
  set("markdown", "snippetSets.markdown", ["markdown"], MD),
  set("shell", "snippetSets.shell", ["shellscript"], SHELL),
];
/** How many snippets a set has (not counting a second prefix twice). */
export const sizeOf = (s: SnippetSet) => new Set(s.list.map((d) => d.id)).size;

/** The built-in snippets of each language, by its name as VS Code and the language servers have it. */
export const BUILT_IN: Record<string, SnippetDef[]> = {};
for (const s of SETS) for (const l of s.langs) (BUILT_IN[l] ||= []).push(...s.list);

/** Prefixes that are a statement's keyword in some language ("function", "for", "def"…). Where the list has the keyword
 *  itself, a snippet with that prefix is put first and the bare keyword right under it (../completion/). */
export const KEYWORD_PREFIXES = new Set([
  "function",
  "for",
  "if",
  "while",
  "switch",
  "try",
  "class",
  "import",
  "do",
  "else",
  "elif",
  "def",
  "with",
  "match",
  "fn",
  "func",
  "struct",
  "enum",
  "interface",
  "type",
  "impl",
  "trait",
  "loop",
  "namespace",
  "throw",
  "raise",
  "export",
  "package",
  "select",
  "defer",
  "lambda",
  "case",
  "from",
  "let",
]);

/** A file's language by its name's ending ("" for one without snippets of its own). */
const BY_EXT: Record<string, string> = {
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascriptreact",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescriptreact",
  py: "python",
  pyi: "python",
  html: "html",
  htm: "html",
  vue: "vue",
  svelte: "svelte",
  css: "css",
  scss: "scss",
  less: "less",
  rs: "rust",
  go: "go",
  c: "c",
  h: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  hxx: "cpp",
  json: "json",
  jsonc: "jsonc",
  md: "markdown",
  markdown: "markdown",
  sh: "shellscript",
  bash: "shellscript",
  zsh: "shellscript",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  xml: "xml",
  svg: "xml",
  java: "java",
  cs: "csharp",
  php: "php",
  rb: "ruby",
  swift: "swift",
  kt: "kotlin",
  lua: "lua",
  sql: "sql",
  ps1: "powershell",
  bat: "bat",
  dart: "dart",
  zig: "zig",
};
export const languageOf = (path: string) => BY_EXT[(/\.([^./\\]+)$/.exec(path)?.[1] || "").toLowerCase()] || "";
/** The languages a snippet can be kept to, for picking (Settings → Snippets). */
export const LANGUAGES = [...new Set(Object.values(BY_EXT))].sort();
