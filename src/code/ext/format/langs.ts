// The kinds of file a formatter is chosen for (by their extension, named as VS Code names them), which of them
// Biome knows (the choice is still called "prettier", as people's saved choices are), and the language server each has (as src/code/lsp/ picks it). Nothing of the editor here.
import i18n from "i18next";

export type Choice = "auto" | "prettier" | "server";
/** The formatter's name: Biome stands where Biome did (the "prettier" choice). */
export const FORMATTER = "Biome";

// ---- Kinds of file ----
/** A file's language as VS Code names it, and its name for people. */
export interface Lang {
  id: string;
  name: string;
}
const L = (id: string, name: string): Lang => ({ id, name });
const TS = L("typescript", "TypeScript"),
  JS = L("javascript", "JavaScript"),
  MD = L("markdown", "Markdown"),
  YAML = L("yaml", "YAML"),
  GQL = L("graphql", "GraphQL"),
  HBS = L("handlebars", "Handlebars"),
  HTML = L("html", "HTML"),
  PY = L("python", "Python"),
  C = L("c", "C"),
  CPP = L("cpp", "C++");
const LANGS: Record<string, Lang> = {
  ts: TS,
  mts: TS,
  cts: TS,
  tsx: L("typescriptreact", "TypeScript React"),
  js: JS,
  mjs: JS,
  cjs: JS,
  jsx: L("javascriptreact", "JavaScript React"),
  json: L("json", "JSON"),
  json5: L("json5", "JSON5"),
  jsonc: L("jsonc", "JSON with comments"),
  css: L("css", "CSS"),
  scss: L("scss", "SCSS"),
  less: L("less", "Less"),
  html: HTML,
  htm: HTML,
  vue: L("vue", "Vue"),
  md: MD,
  markdown: MD,
  mdx: L("mdx", "MDX"),
  yaml: YAML,
  yml: YAML,
  graphql: GQL,
  gql: GQL,
  hbs: HBS,
  handlebars: HBS,
  py: PY,
  pyi: PY,
  rs: L("rust", "Rust"),
  go: L("go", "Go"),
  c: C,
  h: C,
  cpp: CPP,
  cc: CPP,
  cxx: CPP,
  hpp: CPP,
  hh: CPP,
  hxx: CPP,
};
const BY_ID = new Map(Object.values(LANGS).map((l) => [l.id, l]));
/** The kinds of file Biome formats (by their extension; server/code/format/run.rs says the same). */
export const PRETTIER_KNOWS = new Set([
  "js",
  "cjs",
  "mjs",
  "jsx",
  "ts",
  "cts",
  "mts",
  "tsx",
  "json",
  "jsonc",
  "css",
  "scss",
  "html",
  "htm",
  "md",
  "markdown",
  "yaml",
  "yml",
  "graphql",
  "gql",
]);
const PRETTIER_LANGS = new Set([...PRETTIER_KNOWS].map((x) => LANGS[x].id));
export const extOf = (path: string) => (/\.([^./\\]+)$/.exec(path)?.[1] || "").toLowerCase();
/** A file's language (null: one nothing here formats, or knows). */
export const langOf = (path: string): Lang | null => LANGS[extOf(path)] || null;
export const langName = (id: string) => BY_ID.get(id)?.name || id;

/** The language servers (server/code/editor/'s ids) and how they're named, in the language shown when asked. */
const SERVERS: Record<string, () => string> = {
  typescript: () => "TypeScript",
  css: () => i18n.t("codeTools:format.server.css"),
  html: () => i18n.t("codeTools:format.server.html"),
  json: () => i18n.t("codeTools:format.server.json"),
  rust: () => "rust-analyzer",
  go: () => "gopls",
  c: () => "clangd",
  python: () => "Pyrefly",
};
/** Which language server a language has (as src/code/lsp/ picks it). */
const SERVER_OF: Record<string, string> = {
  typescript: "typescript",
  typescriptreact: "typescript",
  javascript: "typescript",
  javascriptreact: "typescript",
  css: "css",
  scss: "css",
  less: "css",
  html: "html",
  json: "json",
  jsonc: "json",
  python: "python",
  rust: "rust",
  go: "go",
  c: "c",
  cpp: "c",
};
/** Servers that never format (Pyrefly only checks). */
export const NO_FORMAT = new Set(["python"]);
export const serverOf = (lang: string) => SERVER_OF[lang] || null;
/** A server's name; for none known, "Language server". */
export const serverName = (id: string | null | undefined) =>
  id ? SERVERS[id]?.() || id : i18n.t("codeTools:format.server.generic");
/** Whether a language has a language server that can format it. */
export const serverFormats = (lang: string) => {
  const s = serverOf(lang);
  return !!s && !NO_FORMAT.has(s);
};
/** The choices a language can have besides "by itself" (Settings lists only these). */
export const choicesOf = (lang: string): Choice[] => [
  "auto",
  ...(PRETTIER_LANGS.has(lang) ? ["prettier" as const] : []),
  ...(serverFormats(lang) ? ["server" as const] : []),
];
