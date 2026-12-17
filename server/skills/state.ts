// Where skills are kept (data/skills), which are switched off and which places they're got from, and the limits of one.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";

export const DIR = path.join(DATA, "skills");
const STATE_FILE = path.join(DIR, "skills.json");
export const DEFAULT_SOURCE = "anthropics/skills";
/** Limits for one skill: an instruction folder is small; anything past these isn't one. */
export const MAX_FILES = 250;
export const MAX_BYTES = 20e6;
export const MAX_FILE = 6e6;

export interface State {
  sources: string[];
  off: string[];
}
export function readState(): State {
  let s: any = null;
  try {
    s = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  } catch {
    /* none yet */
  }
  const sources = (Array.isArray(s?.sources) ? s.sources : []).filter(
    (x: unknown): x is string => typeof x === "string" && !!parseSource(x),
  );
  return {
    sources: [...new Set([DEFAULT_SOURCE, ...sources])],
    off: (Array.isArray(s?.off) ? s.off : []).filter((x: unknown) => typeof x === "string"),
  };
}
export function writeState(s: State) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

/** "owner/repo", as typed or pasted as a GitHub address. */
export function parseSource(text: string): { owner: string; repo: string } | null {
  const m = text
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/\/+$/, "")
    .match(/^([\w.-]{1,60})\/([\w.-]{1,100})(?:\/tree\/[^/]+)?$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}
