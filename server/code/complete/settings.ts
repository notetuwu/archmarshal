// What the person chose for suggestions (kept in data/code/suggest.json), the sizes a suggestion may have, the limits,
// and the error with a status the other parts use.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../../store";

export type Reply = (status: number, body: unknown) => void;
export type Size = "line" | "lines" | "block";
export interface Suggest {
  on: boolean;
  model: string;
  /** How long after the last key a suggestion is asked for (ms). */ delay: number;
  size: Size;
  /** A suggestion may start (or load) the model when it isn't running; else none comes until it is. */ wake: boolean;
}

export const FILE = path.join(DATA, "code", "suggest.json");
export const DEFAULTS: Suggest = { on: false, model: "", delay: 400, size: "lines", wake: false };
export const SIZES: Record<Size, { tokens: number; lines: number; words: string }> = {
  line: { tokens: 64, lines: 1, words: "Finish the line being written: one line at most." },
  lines: {
    tokens: 160,
    lines: 6,
    words: "Finish the statement or the small block being written: a few lines at most.",
  },
  block: {
    tokens: 420,
    lines: 24,
    words: "Finish the function or the block being written: about twenty lines at most.",
  },
};
/** How much of the file goes along (characters before and after the cursor), and how long an answer may take. */
export const BEFORE = 8000,
  AFTER = 2000,
  PATIENCE = 25_000;
export const MARK = "<CURSOR>";

export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export function clean(s: any): Suggest {
  const delay = Number(s?.delay);
  return {
    on: s?.on === true,
    model: typeof s?.model === "string" && s.model.length <= 300 ? s.model : "",
    delay: Number.isFinite(delay) ? Math.min(3000, Math.max(100, Math.round(delay))) : DEFAULTS.delay,
    size: s?.size === "line" || s?.size === "lines" || s?.size === "block" ? s.size : DEFAULTS.size,
    wake: s?.wake === true,
  };
}
let kept: Suggest | null = null;
export function read(): Suggest {
  if (kept) return kept;
  try {
    kept = clean(JSON.parse(fs.readFileSync(FILE, "utf8")));
  } catch {
    kept = { ...DEFAULTS };
  }
  return kept;
}
export function write(patch: any): Suggest {
  const next = clean({ ...read(), ...(patch && typeof patch === "object" ? patch : {}) });
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(next, null, 2));
  return (kept = next);
}
