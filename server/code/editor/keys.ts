// The keyboard shortcuts the person changed, kept in data/keybindings.json.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { KeyBindings } from "../../../shared/editor";
import { DATA } from "../../store";

export const KEYS_FILE = path.join(DATA, "keybindings.json");
// ---- Keyboard shortcuts ----
export function readKeys(): KeyBindings {
  try {
    return cleanKeys(JSON.parse(fs.readFileSync(KEYS_FILE, "utf8")).bindings);
  } catch {
    return {};
  }
}
export function cleanKeys(raw: unknown): KeyBindings {
  const out: KeyBindings = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, keys] of Object.entries(raw).slice(0, 500)) {
    if (!/^[\w.-]{1,80}$/.test(id) || !Array.isArray(keys)) continue;
    out[id] = keys.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 60).slice(0, 4);
  }
  return out;
}
export function writeKeys(bindings: KeyBindings) {
  fs.mkdirSync(DATA, { recursive: true });
  const tmp = `${KEYS_FILE}.${crypto.randomBytes(4).toString("hex")}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ bindings }, null, 2));
  fs.renameSync(tmp, KEYS_FILE);
}
