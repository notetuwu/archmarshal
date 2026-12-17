// What's switched off of the built-in snippets, and the packs installed: kept in data/snippet-packs.json, with each
// pack's snippet files in data/snippet-packs/<id>.json.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../../store";
import { Bad, clean, ID, isStrings, writeJson, type Snippets } from "./common";

export const STATE = path.join(DATA, "snippet-packs.json");
export const PACKS = path.join(DATA, "snippet-packs");
export interface PackFile {
  file: string;
  languages: string[];
  snippets: Snippets;
}
export interface PackMeta {
  id: string;
  title: string;
  publisher: string;
  version: string;
  description: string;
  on: boolean;
  installedAt: number;
  files: { languages: string[]; count: number }[];
}
export interface State {
  off: { sets: string[]; ones: string[] };
  packs: PackMeta[];
}

export function readState(): State {
  const empty: State = { off: { sets: [], ones: [] }, packs: [] };
  let raw: any;
  try {
    raw = JSON.parse(fs.readFileSync(STATE, "utf8"));
  } catch {
    return empty;
  }
  const strs = (v: unknown) => (isStrings(v) ? v.slice(0, 5000) : []);
  return {
    off: { sets: strs(raw?.off?.sets), ones: strs(raw?.off?.ones) },
    packs: Array.isArray(raw?.packs)
      ? raw.packs.filter((p: any) => p && typeof p.id === "string" && ID.test(p.id))
      : [],
  };
}
export const packPath = (id: string) => path.join(PACKS, `${id}.json`);
/** What the page is told: the state, and the snippets of each pack that's on. */
export function extra(state = readState()) {
  const snippets: Record<string, { languages: string[]; snippets: Snippets }[]> = {};
  for (const p of state.packs) {
    if (!p.on) continue;
    try {
      const files = JSON.parse(fs.readFileSync(packPath(p.id), "utf8")) as PackFile[];
      snippets[p.id] = files.map((f) => ({
        languages: isStrings(f.languages) ? f.languages : [],
        snippets: clean(f.snippets, false),
      }));
    } catch {
      /* its file is gone: it's listed, with nothing in it */
    }
  }
  return { ...state, snippets };
}
export function setOff(body: any) {
  const pick = (v: unknown) => (isStrings(v) ? [...new Set(v.filter((x) => x.length <= 200))].slice(0, 5000) : null);
  const sets = pick(body?.sets),
    ones = pick(body?.ones);
  if (!sets || !ones) throw new Bad(400, "Say which sets and which snippets are off: two lists of names.");
  const state = readState();
  state.off = { sets, ones };
  writeJson(STATE, state);
  return extra(state);
}
