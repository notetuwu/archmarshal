// What the snippets' parts share: the shape of a snippet, the limits, the error with a status, and the checks and
// writing every part uses.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../../store";

export type Reply = (status: number, body: unknown) => void;
export interface Snippet {
  prefix: string | string[];
  body: string | string[];
  description?: string;
  scope?: string;
}
export type Snippets = Record<string, Snippet>;

export const FILE = path.join(DATA, "snippets.json");
export const MAX_FILE = 1024 * 1024,
  MAX_COUNT = 2000,
  MAX_FOLDER_FILES = 40;

export class Bad extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export const within = (parent: string, child: string) => {
  const r = path.relative(parent, child);
  return r === "" || (r !== ".." && !r.startsWith(".." + path.sep) && !path.isAbsolute(r));
};

export const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
/** What of a snippets file is a snippet as we read them: the rest is left out. */
export function clean(raw: unknown, strict: boolean): Snippets {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Bad(400, "Snippets are an object: a name for each, with its prefix and body.");
  const out: Snippets = {};
  let n = 0;
  for (const [name, v] of Object.entries(raw as Record<string, any>)) {
    const ok =
      v &&
      typeof v === "object" &&
      (typeof v.body === "string" || isStrings(v.body)) &&
      (typeof v.prefix === "string" || isStrings(v.prefix) || (!strict && v.prefix == null));
    if (!ok) {
      if (strict)
        throw new Bad(
          400,
          `The snippet "${name.slice(0, 60)}" needs a prefix (what's typed) and a body (what's put in).`,
        );
      continue;
    }
    if (++n > MAX_COUNT) {
      if (strict) throw new Bad(400, `That's more than ${MAX_COUNT} snippets.`);
      break;
    }
    out[name] = {
      prefix: v.prefix ?? "",
      body: v.body,
      ...(typeof v.description === "string" ? { description: v.description } : {}),
      ...(typeof v.scope === "string" && v.scope.trim() ? { scope: v.scope } : {}),
    };
  }
  return out;
}

/** Writes a file beside where it goes and moves it over, so a half-written file is never what's read. */
export function writeJson(file: string, data: unknown, max = MAX_FILE * 2) {
  const text = JSON.stringify(data, null, 2) + "\n";
  if (Buffer.byteLength(text) > max) throw new Bad(400, "That's too much to keep.");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}

/** An extension's id as Open VSX has it: its publisher's namespace and its name, with a dot between. */
export const ID = /^[\w\-+$~]{1,100}\.[\w\-+$~]{1,100}$/;
export const mb = (n: number) => `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
