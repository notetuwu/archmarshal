// The files of a model that is taken away: the paths its run config names in Strata's data folder, and their size.
import fs from "node:fs";
import path from "node:path";

// ---- Taking a model away ---------------------------------------------------------------------------------------------------

/** Every path a run config names inside Strata's data folder — the model's files and its pack. A config can point at a
 *  file another model's config points at too (and at files nowhere near the model: the engine under components, the
 *  terminal), so only paths inside the data folder are the model's own to take. */
export function configPaths(cfg: any, data: string): string[] {
  const under = (v: string) => v.toLowerCase().startsWith(data.toLowerCase() + path.sep);
  const found = new Set<string>();
  const walk = (v: any) => {
    if (typeof v === "string") {
      if (v && under(v)) found.add(path.normalize(v));
      return;
    }
    if (Array.isArray(v)) {
      v.forEach(walk);
      return;
    }
    if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(cfg);
  return [...found];
}

/** How much room a file or folder takes. */
export function roomOf(p: string): number {
  let sum = 0;
  const look = (q: string) => {
    let names: fs.Dirent[] = [];
    try {
      names = fs.readdirSync(q, { withFileTypes: true });
    } catch {
      return;
    }
    for (const n of names) {
      const full = path.join(q, n.name);
      if (n.isDirectory()) look(full);
      else {
        try {
          sum += fs.statSync(full).size;
        } catch {
          /* gone */
        }
      }
    }
  };
  try {
    const st = fs.statSync(p);
    if (!st.isDirectory()) return st.size;
  } catch {
    return 0;
  }
  look(p);
  return sum;
}
