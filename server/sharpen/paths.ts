// The paths a message names that are there on this computer (a file, or a folder and what's in it).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { hidden, type Scope } from "../code/scope";
import { guardOf } from "./folder";

/** The paths the message names that are there (a file, or a folder and what's in it), looked for where it's worked on
 *  and in the places it names. */
export function namedPaths(text: string, bases: { folder: string; guard: Scope }[]): string[] {
  const said = new Set<string>();
  for (const m of text.matchAll(/["'`]([^"'`\n]{2,200})["'`]|((?:[A-Za-z]:)?[~\w.-]*[\\/][\w.\\/-]*[\w-])/g)) {
    const t = (m[1] || m[2] || "").trim();
    if (/[\\/]/.test(t) && !/^https?:|^\/\//i.test(t)) said.add(t);
  }
  const out: string[] = [];
  for (const t of [...said].slice(0, 12)) {
    const abs = /^~[\\/]/.test(t)
      ? path.join(os.homedir(), t.slice(2))
      : process.platform === "win32" && /^\/[a-z]\//i.test(t)
        ? `${t[1]}:${t.slice(2)}`
        : t;
    const tries = path.isAbsolute(abs)
      ? [abs]
      : bases.flatMap((b) => [path.resolve(b.folder, abs), path.resolve(path.dirname(b.folder), abs)]);
    for (const full of tries) {
      if (hidden(guardOf(path.parse(full).root), full) || bases.some((b) => hidden(b.guard, full))) break;
      let st: fs.Stats;
      try {
        st = fs.statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) {
        let names: string[] = [];
        try {
          names = fs
            .readdirSync(full, { withFileTypes: true })
            .filter((e) => !/^(\.git|node_modules)$/.test(e.name))
            .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
            .sort();
        } catch {
          /* unreadable */
        }
        out.push(
          `"${t}" is the folder ${full}${names.length ? `, holding ${names.slice(0, 20).join(", ")}${names.length > 20 ? ", …" : ""}` : ", empty"}`,
        );
      } else
        out.push(
          `"${t}" is the file ${full} (${st.size < 1024 ? `${st.size} bytes` : `${Math.round(st.size / 1024)} KB`})`,
        );
      break;
    }
    if (out.length >= 8) break;
  }
  return out;
}
