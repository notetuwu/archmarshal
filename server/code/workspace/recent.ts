// The folders used lately, for the folder picker.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../../store";
import { isDir, fold } from "./common";

// ---- The folders used lately -------------------------------------------------------------------------------------------

const RECENT_FILE = path.join(DATA, "code", "folders.json");
function readRecent(): string[] {
  try {
    const list = JSON.parse(fs.readFileSync(RECENT_FILE, "utf8"));
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && !!x) : [];
  } catch {
    return [];
  }
}
/** A folder was used for code mode: it goes to the top of the recent ones. */
export function usedFolder(folder: string) {
  if (typeof folder !== "string" || !path.isAbsolute(folder)) return;
  const full = path.resolve(folder);
  const list = [full, ...readRecent().filter((f) => fold(f) !== fold(full))].slice(0, 8);
  try {
    fs.mkdirSync(path.dirname(RECENT_FILE), { recursive: true });
    fs.writeFileSync(RECENT_FILE, JSON.stringify(list, null, 2));
  } catch {
    /* next time */
  }
}
/** The last folders used, newest first: those that are still there. */
export function recentFolders(): string[] {
  return readRecent().filter(isDir).slice(0, 8);
}
