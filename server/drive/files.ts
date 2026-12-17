// What Drive (server/drive/routes/) does with files, all inside one drive: listing, making folders, renaming, moving, deleting into
// .trash, and taking uploads. Every path from the page goes through safe.ts first. Deleting never removes anything
// for good: it moves things into <drive>/.trash, which listings leave out.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { kindOf } from "./kinds";
import { PathError, resolve, resolveDir, segments, uniqueName } from "./safe";
export { IMAGE_EXT, VIDEO_EXT, TEXT_EXT, kindOf } from "./kinds";
export { reveal, writeText, saveUpload } from "./files-write";

export const TRASH = ".trash";

export interface Entry {
  name: string;
  dir: boolean;
  size: number;
  mtime: number;
  ctime: number;
  kind: string;
  hasKids: boolean;
}

/** Names in order, "2" before "10". (Made once: a folder of thousands compares tens of thousands of times.) */
const NAMES = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/** One file as a folder's list has it, or null when it isn't there. */
export async function entryOf(dir: string, name: string): Promise<Entry | null> {
  const st = await fsp.lstat(path.join(dir, name)).catch(() => null);
  return st?.isFile()
    ? {
        name,
        dir: false,
        size: st.size,
        mtime: st.mtimeMs,
        ctime: st.birthtimeMs || st.mtimeMs,
        kind: kindOf(name),
        hasKids: false,
      }
    : null;
}

/** One folder's entries: search (in this folder only), then folders first, then by the sort asked for. */
export async function list(
  root: string,
  rel: string,
  opts: { q?: string; sort?: "name" | "date" | "size"; dir?: "asc" | "desc" } = {},
): Promise<Entry[]> {
  const dir = resolveDir(root, rel);
  const names = await fsp.readdir(dir, { withFileTypes: true });
  const out: Entry[] = [];
  for (const de of names) {
    if (de.name === TRASH) continue; // the trash is the app's own, not shown among the files
    if (opts.q && !de.name.toLowerCase().includes(opts.q.toLowerCase())) continue;
    let st: fs.Stats | null = null;
    try {
      st = await fsp.lstat(path.join(dir, de.name));
    } catch {
      continue;
    } // gone meanwhile
    if (st.isSymbolicLink()) continue; // links are never followed or shown
    // Whether a folder holds anything, so the page can draw it full or empty at a glance.
    let hasKids = false;
    if (de.isDirectory()) {
      try {
        hasKids = (await fsp.readdir(path.join(dir, de.name))).some((n) => n !== TRASH);
      } catch {
        hasKids = false;
      }
    }
    out.push({
      name: de.name,
      dir: de.isDirectory(),
      size: st.isDirectory() ? -1 : st.size,
      mtime: st.mtimeMs,
      ctime: st.birthtimeMs || st.mtimeMs,
      kind: de.isDirectory() ? "folder" : kindOf(de.name),
      hasKids,
    });
  }
  const asc = opts.dir !== "desc" ? 1 : -1,
    { compare } = NAMES;
  out.sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    switch (opts.sort) {
      case "date":
        return (a.mtime - b.mtime) * asc;
      case "size":
        return (a.size - b.size) * asc;
      default:
        return compare(a.name, b.name) * asc;
    }
  });
  return out;
}

/** A new folder inside `rel` ("" for the Drive's top). */
export async function mkdir(root: string, rel: string, name: string): Promise<string> {
  const dir = resolveDir(root, rel);
  const clean = String(name || "").trim();
  if (!clean || clean === "." || clean === "..") throw new PathError("The folder needs a name.");
  // The name goes through the same rules as any path: no escapes, nothing that isn't a plain name.
  const parts = segments(clean);
  if (parts.length !== 1) throw new PathError("The folder needs a plain name.");
  const target = path.join(dir, uniqueName(dir, clean));
  await fsp.mkdir(target);
  return path.relative(resolveDir(root, ""), target) || clean;
}

/** Rename an entry of the folder `rel`: `from` and `to` are plain names. A taken name is refused. */
export async function rename(root: string, rel: string, from: string, to: string): Promise<string> {
  const dir = resolveDir(root, rel);
  const clean = String(to || "").trim();
  const parts = segments(clean);
  if (parts.length !== 1) throw new PathError("A plain name, not a path.");
  const src = resolve(root, path.posix.join(rel || ".", String(from)));
  if (!fs.existsSync(src)) throw new PathError(`"${from}" isn't there.`);
  const dest = path.join(dir, clean);
  if (fs.existsSync(dest)) throw new PathError(`There already is a "${clean}" here.`);
  await fsp.rename(src, dest);
  return clean;
}

/** Move entries of one folder into another (drag onto a folder). `items` are names; `to` is the folder's path.
 *  Answers with what moved and the name it ended up under (a taken one gets " (2)", as an upload does). */
export async function move(
  root: string,
  rel: string,
  items: string[],
  to: string,
): Promise<{ name: string; to: string }[]> {
  const fromDir = resolveDir(root, rel);
  const toDir = resolveDir(root, to);
  const done: { name: string; to: string }[] = [];
  for (const name of items) {
    const parts = segments(name);
    if (parts.length !== 1) throw new PathError("That isn't a plain name.");
    const src = resolve(root, path.posix.join(rel || ".", name));
    if (!fs.existsSync(src)) throw new PathError(`"${name}" isn't there.`);
    if (path.resolve(src) === path.resolve(toDir) || src.startsWith(toDir + path.sep))
      throw new PathError(`"${name}" is already in that folder.`);
    const dest = path.join(toDir, uniqueName(toDir, name));
    await fsp.rename(src, dest);
    done.push({ name, to: path.basename(dest) });
  }
  return done;
}

/** Delete into .trash: each item is moved to <drive>/.trash, named so nothing is ever overwritten. Nothing is
 *  removed for good; the trash is left out of listings. `items` are paths inside the drive (a folder or a file). */
export async function trash(root: string, items: string[]): Promise<string[]> {
  for (const name of items) await trashOne(root, name);
  return [...items];
}
/** The same for one: where in the trash it is now. */
export async function trashOne(root: string, name: string): Promise<string> {
  const trashDir = path.join(resolveDir(root, ""), TRASH);
  await fsp.mkdir(trashDir, { recursive: true });
  const src = resolve(root, name); // segments() inside resolve has refused anything that isn't plain names
  if (!fs.existsSync(src)) throw new PathError(`"${name}" isn't there.`);
  const base = `${new Date().toISOString().slice(0, 10)} ${path.basename(src)}`,
    dest = path.join(trashDir, uniqueName(trashDir, base));
  await fsp.rename(src, dest);
  return dest;
}
