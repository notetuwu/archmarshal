// Which language server is there for which kind of file (by its extension), and the limits of the connections.

/** By extension: which server, and the language's name in the protocol. */
export const KINDS: Record<string, [string, string]> = {
  ts: ["typescript", "typescript"],
  mts: ["typescript", "typescript"],
  cts: ["typescript", "typescript"],
  tsx: ["typescript", "typescriptreact"],
  js: ["typescript", "javascript"],
  mjs: ["typescript", "javascript"],
  cjs: ["typescript", "javascript"],
  jsx: ["typescript", "javascriptreact"],
  py: ["python", "python"],
  pyi: ["python", "python"],
  css: ["css", "css"],
  scss: ["css", "scss"],
  less: ["css", "less"],
  html: ["html", "html"],
  htm: ["html", "html"],
  json: ["json", "json"],
  jsonc: ["json", "jsonc"],
  rs: ["rust", "rust"],
  go: ["go", "go"],
  c: ["c", "c"],
  h: ["c", "c"],
  cpp: ["c", "cpp"],
  cc: ["c", "cpp"],
  cxx: ["c", "cpp"],
  hpp: ["c", "cpp"],
  hh: ["c", "cpp"],
  hxx: ["c", "cpp"],
};
export const extOf = (path: string) => (/\.([^./\\]+)$/.exec(path)?.[1] || "").toLowerCase();
/** A connection with no files left is ended after this long. */
export const IDLE_MS = 120_000;
/** The kinds of server started for the Problems tab without a file open: those that answer for any file (pull). */
export const SWEEP = new Set(["typescript"]);
/** At most this many files that aren't open are asked about, per server. */
export const SWEEP_MAX = 3000;
