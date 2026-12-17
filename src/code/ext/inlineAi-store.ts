// Suggestions as you type: what the person chose for them (kept on the server, server/code/complete.ts) and what
// they're doing right now, for every part of the page that shows or changes it: the editor (inlineAi.ts), the status
// bar's item (inlineAi-status.tsx) and Settings → Code editor (../settings/AiSettings.tsx). Nothing of the editor
// is loaded by this file, so Settings can use it before a file was ever opened.
import i18n from "i18next";
import { useSyncExternalStore } from "react";
import { api, put } from "../../api";

export type SuggestSize = "line" | "lines" | "block";
export interface Suggest {
  /** Suggestions come by themselves a moment after typing stops. */
  on: boolean;
  /** The model asked, as the model list names it ("ollama::qwen2.5-coder:7b"; "" for none picked yet). */
  model: string;
  /** How long after the last key one is asked for, in milliseconds. */
  delay: number;
  /** How much one may be: the rest of the line, a few lines, a whole block. */
  size: SuggestSize;
  /** A suggestion may start (or load) the model when it isn't running; else none comes until it is. */
  wake: boolean;
}
/** What's going on: `asking` while a model is being asked; `error` when the last one failed (why, in plain words);
 *  `unread` when what was chosen couldn't be read from the server (why). */
export interface SuggestNow {
  settings: Suggest;
  loaded: boolean;
  asking: boolean;
  error: string;
  unread: string;
}

const AT = "/api/code/x/complete";
let now: SuggestNow = {
  settings: { on: false, model: "", delay: 400, size: "lines", wake: false },
  loaded: false,
  asking: false,
  error: "",
  unread: "",
};
const listeners = new Set<() => void>();
function set(patch: Partial<SuggestNow>) {
  now = { ...now, ...patch };
  for (const l of listeners) l();
}

let asked: Promise<void> | null = null;
/** Reads what was chosen from the server, once. */
export function loadSuggest(): Promise<void> {
  return (asked ??= api<{ settings: Suggest }>(AT).then(
    (r) => set({ settings: r.settings, loaded: true, unread: "" }),
    (e) => {
      asked = null;
      set({ unread: (e as Error).message || i18n.t("codeTools:inlineAi.noAnswer") });
    },
  ));
}
loadSuggest();
/** Reads what was chosen again (a chat changed it for the person: src/ownSettings.ts). */
export function reloadSuggest(): Promise<void> {
  asked = null;
  return loadSuggest();
}

export const suggestNow = () => now;
export function useSuggest(): SuggestNow {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => now,
  );
}
/** Other code that wants to know when something changed (the editor drops what it shows when they're switched off). */
export function onSuggest(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Changes what was chosen: at once here, then on the server. Says why when it couldn't be saved. */
export async function setSuggest(patch: Partial<Suggest>): Promise<string> {
  const before = now.settings;
  failedAt = 0;
  set({ settings: { ...before, ...patch }, error: "" });
  try {
    const r = await put<{ settings: Suggest }>(AT, patch);
    set({ settings: r.settings, loaded: true });
    return "";
  } catch (e) {
    set({ settings: before });
    return (e as Error).message;
  }
}

let asking = 0,
  failedAt = 0;
/** Whether the last suggestion failed a moment ago: then none is asked for by itself for a while, so a model that
 *  isn't there isn't asked again at every pause in typing. (Asking by hand, or changing a setting, ends the rest.) */
export const suggestRests = () => Date.now() - failedAt < 15_000;
/** Asks the model for what belongs at the cursor. "" when nothing fits or `signal` stopped it; throws with the
 *  reason when it failed. The server is told too when it's stopped, so the model doesn't go on for nothing. */
export async function askSuggestion(
  req: { path: string; root: string; rel: string; language: string; before: string; after: string },
  signal: AbortSignal,
): Promise<string> {
  const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const stop = () => {
    fetch(`${AT}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      keepalive: true,
    }).catch(() => {});
  };
  signal.addEventListener("abort", stop);
  asking++;
  set({ asking: true });
  try {
    const r = await api<{ text: string }>(AT, { method: "POST", body: JSON.stringify({ id, ...req }), signal });
    if (!signal.aborted) {
      failedAt = 0;
      set({ error: "" });
    }
    return signal.aborted ? "" : r.text || "";
  } catch (e) {
    if (signal.aborted) return "";
    failedAt = Date.now();
    set({ error: (e as Error).message });
    throw e;
  } finally {
    signal.removeEventListener("abort", stop);
    set({ asking: --asking > 0 });
  }
}
