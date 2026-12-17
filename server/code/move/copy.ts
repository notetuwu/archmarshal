// Which names are taken in a folder (with a free one for each), and copying a file or folder.
import fs from "node:fs";
import path from "node:path";
import { Bad, fold, isDir, lstat, MAX_COPY_BYTES, MAX_COPY_ENTRIES, plain, within } from "./common";
import { at, folderAt, nameOf, rootOf } from "./paths";

/** A name nothing in the folder has: "notes copy.md", then "notes copy 2.md"… */
export function freeName(dirFull: string, name: string, also: Set<string>): string {
  const dot = name.lastIndexOf("."),
    stem = dot > 0 ? name.slice(0, dot) : name,
    ext = dot > 0 ? name.slice(dot) : "";
  for (let n = 1; n < 1000; n++) {
    const next = `${stem} copy${n > 1 ? ` ${n}` : ""}${ext}`;
    if (!lstat(path.join(dirFull, next)) && !also.has(fold(next))) return next;
  }
  throw new Bad(400, "There are too many copies with that name.");
}
export function check(root: string, b: any) {
  const d = folderAt(root, b?.dir);
  const names: unknown[] = Array.isArray(b?.names) ? b.names.slice(0, 2000) : [];
  const taken: { name: string; free: string }[] = [],
    given = new Set<string>();
  for (const raw of names) {
    const name = nameOf(raw);
    at(root, path.join(d.full, name), { link: true });
    if (!lstat(path.join(d.full, name))) continue;
    const free = freeName(d.full, name, given);
    given.add(fold(free));
    taken.push({ name, free });
  }
  return { taken };
}

// ---- Copying -----------------------------------------------------------------------------------------------------------

/** How much there is under a path (links not followed); stops counting once it's too much. */
export function measure(full: string): { entries: number; bytes: number } {
  let entries = 0,
    bytes = 0;
  const walk = (p: string) => {
    const st = lstat(p);
    if (!st || entries > MAX_COPY_ENTRIES || bytes > MAX_COPY_BYTES) return;
    entries++;
    if (st.isDirectory()) {
      let list: string[] = [];
      try {
        list = fs.readdirSync(p);
      } catch {
        /* can't be read: the copy says so */
      }
      for (const n of list) walk(path.join(p, n));
    } else bytes += st.size;
  };
  walk(full);
  return { entries, bytes };
}

export async function copy(root: string, b: any) {
  const from = at(b?.fromRoot ? rootOf(b.fromRoot) : root, b?.from, { link: true }),
    to = at(root, b?.to, { link: true });
  if (!lstat(from.full)) throw new Bad(404, "That isn't there (anymore).");
  if (within(from.full, to.full))
    throw new Bad(
      400,
      fold(from.full) === fold(to.full) ? "That would copy it onto itself." : "A folder can't be copied into itself.",
    );
  if (lstat(to.full)) throw new Bad(409, "There's already something with that name.", { taken: true });
  if (!isDir(path.dirname(to.full))) throw new Bad(404, "That folder isn't there (anymore).");
  const size = measure(from.full);
  if (size.entries > MAX_COPY_ENTRIES || size.bytes > MAX_COPY_BYTES)
    throw new Bad(
      413,
      "That's too much to copy from here (more than 20,000 files, or over 2 GB). Copy it in the file manager instead.",
    );
  try {
    await fs.promises.cp(from.full, to.full, {
      recursive: true,
      force: false,
      errorOnExist: true,
      verbatimSymlinks: true,
    });
  } catch (e) {
    // (Half a copy isn't left lying there.)
    try {
      fs.rmSync(to.full, { recursive: true, force: true });
    } catch {
      /* what's left stays */
    }
    throw plain(e);
  }
  return { ok: true, path: to.rel };
}
