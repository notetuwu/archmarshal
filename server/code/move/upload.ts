// Files dropped in from the computer's file manager, written into a folder.
import fs from "node:fs";
import path from "node:path";
import { Bad, MAX_FILE, MAX_FILES, plain } from "./common";
import { at, folderAt } from "./paths";

/** Writes each file under `dir` (its `path` may have folders, which are made). A file that's already there is left
 *  as it is and named in `skipped`: the page asks about taken names before it sends. */
export function upload(root: string, b: any) {
  const d = folderAt(root, b?.dir);
  const files: any[] = Array.isArray(b?.files) ? b.files : [],
    dirs: unknown[] = Array.isArray(b?.dirs) ? b.dirs : [];
  if (files.length + dirs.length > MAX_FILES)
    throw new Bad(413, `That's too many files at once (more than ${MAX_FILES}).`);
  const inDir = (raw: unknown) => {
    if (typeof raw !== "string" || !raw || path.isAbsolute(raw) || /^[\\/]/.test(raw))
      throw new Bad(400, "Say which path.");
    return at(root, path.join(d.full, raw));
  };
  const made: string[] = [],
    skipped: string[] = [];
  // Everything is checked before anything is written: one path that's refused means nothing of this request is made.
  const folders = dirs.map(inDir),
    todo = files.map((file) => {
      const f = inDir(file?.path);
      if (typeof file?.data !== "string") throw new Bad(400, "A file came without what's in it.");
      // (Four letters of base64 are three bytes: too big is seen before it's unpacked.)
      if (file.data.length > (MAX_FILE * 4) / 3 + 8)
        throw new Bad(
          413,
          `"${path.basename(f.full)}" is too big to bring in this way (over 25 MB). Copy it in the file manager instead.`,
        );
      return { f, text: file.data as string };
    });
  for (const f of folders) {
    try {
      fs.mkdirSync(f.full, { recursive: true });
    } catch (e) {
      throw plain(e);
    }
  }
  for (const { f, text } of todo) {
    const data = Buffer.from(text, "base64");
    try {
      fs.mkdirSync(path.dirname(f.full), { recursive: true });
      fs.writeFileSync(f.full, data, { flag: "wx" });
      made.push(f.rel);
    } catch (e: any) {
      if (e?.code === "EEXIST") skipped.push(f.rel);
      else throw plain(e);
    }
  }
  return { ok: true, made, skipped };
}
