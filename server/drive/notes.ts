// The description of one file or folder (the Drive sidebar's Details tab), kept in data/drive-notes.json as
// { "<drive>|<rel>": { text, updated } }. One note per drive and path inside it; saving replaces the text. The path
// is checked by the caller (server/drive/routes.ts, through safe.ts), so a note can never name a path outside its
// drive. Saving a description also leaves an event in the activity list (server/drive/activity.ts).
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";

const FILE = () => path.join(DATA, "drive-notes.json");
/** What a description may be at most (the route refuses more). */
export const NOTE_MAX = 2000;

type Notes = Record<string, { text: string; updated: number }>;

function readAll(): Notes {
  try {
    const n = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    return n && typeof n === "object" && !Array.isArray(n) ? n : {};
  } catch {
    return {};
  }
}

const key = (drive: string, rel: string) => `${drive}|${rel}`;

/** One item's description: its text and when it was last saved ("" and 0 when there is none). */
export function getNote(drive: string, rel: string): { text: string; updated: number } {
  return readAll()[key(drive, rel)] || { text: "", updated: 0 };
}

/** Saves one item's description and answers with when it was saved. */
export function setNote(drive: string, rel: string, text: string): { text: string; updated: number } {
  const all = readAll();
  const note = { text, updated: Date.now() };
  all[key(drive, rel)] = note;
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(all, null, 2));
  return note;
}
