// Which formatter formats a kind of file, as VS Code's "[typescript]": {"editor.defaultFormatter"}: by itself (Prettier
// when there is one, else the language server), Prettier, or the language server. Kept per language in the browser,
// asked by ./format.ts each time it formats, shown in the status bar (./format-menu.tsx), in Settings → Code editor →
// Formatting and in "Pick the formatter for this kind of file". Nothing of the editor is loaded by this file, so the
// status bar and Settings can use it before CodeMirror is.
import { useSyncExternalStore } from "react";
import type { EditorView } from "@codemirror/view";
import { run } from "../../commands";
import { kept } from "../files";
import { formatInfo, type FormatInfo } from "./format-store";

export type Choice = "auto" | "prettier" | "server";

// ---- Kinds of file ----
/** A file's language as VS Code names it, and its name for people. */
export interface Lang { id: string; name: string }
const L = (id: string, name: string): Lang => ({ id, name });
const TS = L("typescript", "TypeScript"), JS = L("javascript", "JavaScript"), MD = L("markdown", "Markdown"), YAML = L("yaml", "YAML"),
  GQL = L("graphql", "GraphQL"), HBS = L("handlebars", "Handlebars"), HTML = L("html", "HTML"), PY = L("python", "Python"), C = L("c", "C"), CPP = L("cpp", "C++");
const LANGS: Record<string, Lang> = {
  ts: TS, mts: TS, cts: TS, tsx: L("typescriptreact", "TypeScript React"), js: JS, mjs: JS, cjs: JS, jsx: L("javascriptreact", "JavaScript React"),
  json: L("json", "JSON"), json5: L("json5", "JSON5"), jsonc: L("jsonc", "JSON with comments"), css: L("css", "CSS"), scss: L("scss", "SCSS"), less: L("less", "Less"),
  html: HTML, htm: HTML, vue: L("vue", "Vue"), md: MD, markdown: MD, mdx: L("mdx", "MDX"), yaml: YAML, yml: YAML, graphql: GQL, gql: GQL, hbs: HBS, handlebars: HBS,
  py: PY, pyi: PY, rs: L("rust", "Rust"), go: L("go", "Go"), c: C, h: C, cpp: CPP, cc: CPP, cxx: CPP, hpp: CPP, hh: CPP, hxx: CPP,
};
const BY_ID = new Map(Object.values(LANGS).map((l) => [l.id, l]));
/** The kinds of file Prettier knows without plugins (by their extension). */
export const PRETTIER_KNOWS = new Set(["js", "cjs", "mjs", "jsx", "ts", "cts", "mts", "tsx", "json", "json5", "jsonc", "css", "scss", "less", "html", "htm", "vue", "md", "markdown", "mdx", "yaml", "yml", "graphql", "gql", "hbs", "handlebars"]);
const PRETTIER_LANGS = new Set([...PRETTIER_KNOWS].map((x) => LANGS[x].id));
export const extOf = (path: string) => (/\.([^./\\]+)$/.exec(path)?.[1] || "").toLowerCase();
/** A file's language (null: one nothing here formats, or knows). */
export const langOf = (path: string): Lang | null => LANGS[extOf(path)] || null;
export const langName = (id: string) => BY_ID.get(id)?.name || id;

/** The language servers (server/code/editor.ts's ids) and how they're named: in a menu, and in a sentence. */
const SERVERS: Record<string, { name: string; by: string }> = {
  typescript: { name: "TypeScript", by: "TypeScript's language server" },
  css: { name: "CSS language server", by: "the CSS language server" },
  html: { name: "HTML language server", by: "the HTML language server" },
  json: { name: "JSON language server", by: "the JSON language server" },
  rust: { name: "rust-analyzer", by: "rust-analyzer" },
  go: { name: "gopls", by: "gopls" },
  c: { name: "clangd", by: "clangd" },
  python: { name: "Pyright", by: "Pyright" },
};
/** Which language server a language has (as src/code/lsp.ts picks it). */
const SERVER_OF: Record<string, string> = {
  typescript: "typescript", typescriptreact: "typescript", javascript: "typescript", javascriptreact: "typescript",
  css: "css", scss: "css", less: "css", html: "html", json: "json", jsonc: "json", python: "python", rust: "rust", go: "go", c: "c", cpp: "c",
};
/** Servers that never format (Pyright only checks). */
const NO_FORMAT = new Set(["python"]);
export const serverOf = (lang: string) => SERVER_OF[lang] || null;
export const serverName = (id: string) => SERVERS[id]?.name || id;
export const serverBy = (id: string | null | undefined) => (id && SERVERS[id]?.by) || "the language server";
/** Whether a language has a language server that can format it. */
export const serverFormats = (lang: string) => { const s = serverOf(lang); return !!s && !NO_FORMAT.has(s); };
/** The choices a language can have besides "by itself" (Settings lists only these). */
export const choicesOf = (lang: string): Choice[] => ["auto", ...(PRETTIER_LANGS.has(lang) ? ["prettier" as const] : []), ...(serverFormats(lang) ? ["server" as const] : [])];

// ---- The choice, per language ----
const KEY = "code-formatter";
const clean = (v: unknown): Record<string, "prettier" | "server"> => {
  const out: Record<string, "prettier" | "server"> = {};
  if (v && typeof v === "object") for (const [k, c] of Object.entries(v)) if (c === "prettier" || c === "server") out[k] = c;
  return out;
};
let choices = clean(kept.get<unknown>(KEY, {}));
const listeners = new Set<() => void>();
let version = 0;
const bump = () => { version++; for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const choiceFor = (lang: string): Choice => choices[lang] || "auto";
export function setChoice(lang: string, c: Choice) {
  const next = { ...choices };
  if (c === "auto") delete next[lang]; else next[lang] = c;
  choices = next;
  kept.set(KEY, choices);
  noted.delete(lang);
  bump();
}
/** The languages with a choice other than "by itself", and theirs. */
export function useChoices() { return useSyncExternalStore(subscribe, () => choices); }
// (Another window of the page changed them.)
addEventListener("storage", (e) => { if (e.key === KEY) { choices = clean(kept.get<unknown>(KEY, {})); bump(); } });

/** A choice that can't be met (Prettier removed, the server gone) is said once per language while the page is open:
 *  after that the file is formatted by itself without a word. Returns what to say ("" when it was said already). */
const noted = new Set<string>();
export function unmetNote(lang: Lang, c: Choice, server?: string | null): string {
  if (c === "auto" || noted.has(lang.id)) return "";
  noted.add(lang.id);
  return c === "prettier"
    ? `You picked Prettier for ${lang.name} files, and there's none for this folder now, so they're formatted by themselves until there is (Settings → Code editor → Formatting).`
    : `You picked ${serverBy(server)} for ${lang.name} files, and it isn't running or doesn't format them now, so they're formatted by themselves until it does.`;
}

// ---- Which Prettier a folder has (asked of the server, kept a little while) ----
const infos = new Map<string, { at: number; info: FormatInfo | null; asking?: boolean; error?: string }>();
const FRESH_MS = 30_000;
/** What the server says of Prettier for files in `dir` (an absolute folder): null until it answered. Asks again when
 *  what it has is older than half a minute, or with `again`. */
export function prettierIn(dir: string, again = false): FormatInfo | null | false {
  const x = infos.get(dir);
  if (!x || (!x.asking && (again || Date.now() - x.at > FRESH_MS))) {
    const was = x?.info ?? null;
    infos.set(dir, { at: Date.now(), info: was, asking: true });
    formatInfo(dir).then((info) => { infos.set(dir, { at: Date.now(), info }); bump(); },
      (e) => { infos.set(dir, { at: Date.now(), info: was, error: (e as Error).message }); bump(); });
  }
  const now = infos.get(dir);
  // (The server couldn't be asked: as if there were none, rather than "looking" for ever.)
  return now?.info ?? (now?.error ? false : null);
}
/** Prettier was installed or removed: every folder is asked again. */
export function forgetPrettier() { infos.clear(); bump(); }
/** Re-renders when choices or what's known of Prettier change. */
export function useFormatVersion() { return useSyncExternalStore(subscribe, () => version); }
/** The folder a file is in, as an absolute path (for prettierIn). */
export const dirOf = (at: { root: string; rel: string }) => {
  const rel = at.rel.includes("/") ? at.rel.slice(0, at.rel.lastIndexOf("/")) : "";
  return rel ? `${at.root.replace(/[\\/]+$/, "")}/${rel}` : at.root;
};

// ---- What the file's language server says it can do (./format.ts gives this once the editor is loaded) ----
export interface ServerCan { connected: boolean; format: boolean | null; range: boolean | null }
let probe: (view: EditorView) => ServerCan | null = () => null;
export const setServerProbe = (f: (view: EditorView) => ServerCan | null) => { probe = f; };
export const serverCan = (view: EditorView | null) => (view ? probe(view) : null);

// ---- What would format a file now ----
/** A file's language server as the editor sees it: `state` as src/code/lsp.ts says (none: no server for it, or not
 *  known); `format`: it said it formats (null: not known yet, it isn't running). */
export interface ServerNow { id: string; state: "ready" | "starting" | "installing" | "missing" | "failed" | "off" | "none"; format: boolean | null; message?: string }
/** One formatter in the menu: `off` says why it can't be used now; `fix` what a click on it does then. */
export interface Entry { choice: Choice; name: string; hint: string; /** A server, in a sentence. */ by?: string; off?: string; fix?: "prettier" | "install" | "restart" | "lsp" }
export interface Formatters {
  lang: Lang; choice: Choice; entries: Entry[];
  /** What formats it now: its name ("Prettier", "TypeScript"), null for nothing. */
  now: { by: "prettier" | "server"; name: string; full: string } | null;
  /** The choice can't be met now: by itself is used instead. */
  unmet: boolean;
}
/** Prettier for this file: the folder's own or the downloaded, with its version (null: none; undefined: not known yet). */
export function prettierOf(info: FormatInfo | null | false): { by: "own" | "download"; version?: string } | null | undefined {
  if (info === false) return null;
  if (!info) return undefined;
  if (info.own) return { by: "own", version: info.own };
  if (info.download.ready) return { by: "download", version: info.download.version };
  return null;
}

/** The formatters a file can have, which is chosen, and which would format it now. `prettier`: what the server said
 *  of the file's folder (null: not yet; false: there's no folder to ask about, so none). */
export function formattersFor(path: string, prettier: FormatInfo | null | false, server: ServerNow | null): Formatters | null {
  const lang = langOf(path);
  if (!lang) return null;
  const choice = choiceFor(lang.id), knows = PRETTIER_KNOWS.has(extOf(path));
  const p = knows ? prettierOf(prettier) : null;
  const sid = serverOf(lang.id), s = sid && !NO_FORMAT.has(sid) ? server || { id: sid, state: "none" as const, format: null } : null;
  const entries: Entry[] = [];
  // (Prettier: there, or not installed; the server: running and formatting, starting, missing, stopped.)
  const pName = p ? `Prettier${p.version ? ` ${p.version}` : ""}` : "Prettier";
  if (knows) entries.push(p ? { choice: "prettier", name: "Prettier", hint: p.by === "own" ? `the folder's own, ${p.version || ""}`.replace(/, $/, "") : `downloaded, ${p.version || ""}`.replace(/, $/, "") }
    : p === undefined ? { choice: "prettier", name: "Prettier", hint: "looking…" }
      : { choice: "prettier", name: "Prettier", hint: "not installed", off: "There's no Prettier for this folder: install one in Settings → Code editor → Formatting (or add it to the folder's node_modules).", fix: "prettier" });
  const sOk = !!s && (s.state === "ready" ? s.format !== false : s.state === "starting" || s.state === "installing");
  if (s) {
    const name = serverName(s.id), by = serverBy(s.id);
    entries.push(s.state === "ready" && s.format === false ? { choice: "server", name, by, hint: `doesn't format ${lang.name} files`, off: `${cap(serverBy(s.id))} is running, and says it can't format ${lang.name} files.` }
      : s.state === "ready" ? { choice: "server", name, by, hint: "language server" }
        : s.state === "starting" || s.state === "installing" ? { choice: "server", name, by, hint: s.state === "starting" ? "starting…" : "installing…" }
          : s.state === "missing" ? { choice: "server", name, by, hint: "not installed", off: `${cap(serverBy(s.id))} isn't installed${s.message ? `: ${s.message}` : ""}. Click to see the language servers.`, fix: "lsp" }
            : s.state === "none" ? { choice: "server", name, by, hint: "not running", off: `${cap(serverBy(s.id))} isn't running for this file.`, fix: "lsp" }
              : { choice: "server", name, by, hint: "stopped", off: `${cap(serverBy(s.id))} stopped${s.message ? `: ${s.message}` : ""}. Click to start it again.`, fix: "restart" });
  }
  const auto = p ? { by: "prettier" as const, name: "Prettier", full: `${pName}${p.by === "own" ? " (the folder's own)" : " (downloaded)"}` }
    : s && s.state === "ready" && s.format ? { by: "server" as const, name: serverName(s.id), full: serverBy(s.id) } : null;
  const autoHint = !knows ? (s ? "the language server" : "nothing here formats these files") : s ? "Prettier, else the language server" : "Prettier when there is one";
  entries.unshift({ choice: "auto", name: "By itself", hint: autoHint });
  let now = auto, unmet = false;
  if (choice === "prettier") { if (p) now = auto; else if (p === null || !knows) unmet = true; }
  if (choice === "server") {
    if (s && sOk) now = { by: "server", name: serverName(s.id), full: serverBy(s.id) };
    else unmet = true;
  }
  return { lang, choice, entries, now, unmet };
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What's said once a choice was made. */
export const choiceSaid = (name: string, c: Choice, server: string | null) =>
  c === "auto" ? `${name} files are formatted by themselves now: Prettier when there is one, else the language server.`
    : c === "prettier" ? `${name} files are formatted with Prettier now.` : `${name} files are formatted by ${serverBy(server)} now.`;
/** What a click on a formatter that can't be used now does: leads to where it's installed, or starts it again
 *  (`restart`, the status bar's; else the command). */
export function fixIt(fix: NonNullable<Entry["fix"]>, o: { restart?: () => void; install?: () => void } = {}) {
  if (fix === "prettier") run("settings.editor");
  else if (fix === "restart") { if (o.restart) o.restart(); else run("lsp.restart"); }
  else if (fix === "install" && o.install) o.install();
  else run("settings.lsp");
}
