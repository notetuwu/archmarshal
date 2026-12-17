// Which formatter formats a kind of file, as VS Code's "[typescript]": {"editor.defaultFormatter"}: by itself (Prettier
// when there is one, else the language server), Prettier, or the language server. Kept per language in the browser,
// asked by ./index.ts each time it formats, shown in the status bar (./FormatStatus.tsx), in Settings → Code editor →
// Formatting and in "Pick the formatter for this kind of file". Nothing of the editor is loaded by this file, so the
// status bar and Settings can use it before CodeMirror is.
// Also which Prettier a folder has (asked of the server, kept a little while), and what the file's language server
// says it can do.
import i18n from "i18next";
import { useSyncExternalStore } from "react";
import type { EditorView } from "@codemirror/view";
import { kept } from "../../files";
import { formatInfo, type FormatInfo } from "./store";
import { serverName, type Choice, type Lang } from "./langs";

// ---- The choice, per language ----
const KEY = "code-formatter";
const clean = (v: unknown): Record<string, "prettier" | "server"> => {
  const out: Record<string, "prettier" | "server"> = {};
  if (v && typeof v === "object")
    for (const [k, c] of Object.entries(v)) if (c === "prettier" || c === "server") out[k] = c;
  return out;
};
let choices = clean(kept.get<unknown>(KEY, {}));
const listeners = new Set<() => void>();
let version = 0;
const bump = () => {
  version++;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
export const choiceFor = (lang: string): Choice => choices[lang] || "auto";
export function setChoice(lang: string, c: Choice) {
  const next = { ...choices };
  if (c === "auto") delete next[lang];
  else next[lang] = c;
  choices = next;
  kept.set(KEY, choices);
  noted.delete(lang);
  bump();
}
/** The languages with a choice other than "by itself", and theirs. */
export function useChoices() {
  return useSyncExternalStore(subscribe, () => choices);
}
// (Another window of the page changed them.)
addEventListener("storage", (e) => {
  if (e.key === KEY) {
    choices = clean(kept.get<unknown>(KEY, {}));
    bump();
  }
});

/** A choice that can't be met (Prettier removed, the server gone) is said once per language while the page is open:
 *  after that the file is formatted by itself without a word. Returns what to say ("" when it was said already). */
const noted = new Set<string>();
export function unmetNote(lang: Lang, c: Choice, server?: string | null): string {
  if (c === "auto" || noted.has(lang.id)) return "";
  noted.add(lang.id);
  return c === "prettier"
    ? i18n.t("codeTools:format.unmetPrettier", { lang: lang.name })
    : i18n.t("codeTools:format.unmetServer", { lang: lang.name, server: serverName(server) });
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
    formatInfo(dir).then(
      (info) => {
        infos.set(dir, { at: Date.now(), info });
        bump();
      },
      (e) => {
        infos.set(dir, { at: Date.now(), info: was, error: (e as Error).message });
        bump();
      },
    );
  }
  const now = infos.get(dir);
  // (The server couldn't be asked: as if there were none, rather than "looking" for ever.)
  return now?.info ?? (now?.error ? false : null);
}
/** Prettier was installed or removed: every folder is asked again. */
export function forgetPrettier() {
  infos.clear();
  bump();
}
/** Re-renders when choices or what's known of Prettier change. */
export function useFormatVersion() {
  return useSyncExternalStore(subscribe, () => version);
}
/** The folder a file is in, as an absolute path (for prettierIn). */
export const dirOf = (at: { root: string; rel: string }) => {
  const rel = at.rel.includes("/") ? at.rel.slice(0, at.rel.lastIndexOf("/")) : "";
  return rel ? `${at.root.replace(/[\\/]+$/, "")}/${rel}` : at.root;
};

// ---- What the file's language server says it can do (./pick.ts gives this once the editor is loaded) ----
export interface ServerCan {
  connected: boolean;
  format: boolean | null;
  range: boolean | null;
}
let probe: (view: EditorView) => ServerCan | null = () => null;
export const setServerProbe = (f: (view: EditorView) => ServerCan | null) => {
  probe = f;
};
export const serverCan = (view: EditorView | null) => (view ? probe(view) : null);
