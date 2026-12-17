// The person's own keys for commands, kept on the server (and in the browser, so they're there before it answers),
// and the table of which commands a shortcut runs.
import type { KeyBindings } from "../../shared/editor";
import { api, put } from "../api";
import { normalize } from "./keys";
import { BY_ID, COMMANDS } from "./list";
import { bump, keysVersion } from "./store";
import type { CommandDef } from "./types";

// ---- The person's changes, kept on the server (and in the browser, so they're there before it answers) ----
const LOCAL = "portal-keys";
let custom: KeyBindings = (() => {
  try {
    return JSON.parse(localStorage.getItem(LOCAL) || "{}");
  } catch {
    return {};
  }
})();
api<{ bindings: KeyBindings }>("/api/code/keys")
  .then((r) => {
    custom = r.bindings;
    localStorage.setItem(LOCAL, JSON.stringify(custom));
    bump();
  })
  .catch(() => {});
/** A command's keys now. */
export const keysOf = (id: string): string[] => custom[id] ?? BY_ID.get(id)?.keys ?? [];
export const isChanged = (id: string) => id in custom;
/** Gives a command other keys (null: back to its own). */
export function setKeys(id: string, keys: string[] | null) {
  const next = { ...custom };
  const own = BY_ID.get(id)?.keys ?? [];
  if (keys == null || (keys.length === own.length && keys.every((k, i) => k === own[i]))) delete next[id];
  else next[id] = keys.map(normalize);
  custom = next;
  localStorage.setItem(LOCAL, JSON.stringify(custom));
  bump();
  put("/api/code/keys", { bindings: custom }).catch(() => {});
}
export function resetAllKeys() {
  custom = {};
  localStorage.setItem(LOCAL, "{}");
  bump();
  put("/api/code/keys", { bindings: {} }).catch(() => {});
}
/** By shortcut, the commands it runs. */
let table: Map<string, CommandDef[]> | null = null,
  tableVersion = -1;
export function bindings() {
  if (table && tableVersion === keysVersion()) return table;
  tableVersion = keysVersion();
  table = new Map();
  for (const c of COMMANDS)
    for (const k of keysOf(c.id)) {
      const list = table.get(k) || [];
      list.push(c);
      table.set(k, list);
    }
  return table;
}
/** The other commands a shortcut runs already (to say so before it's taken). */
export const usedBy = (keys: string, except: string) =>
  (bindings().get(normalize(keys)) || []).filter((c) => c.id !== except);
