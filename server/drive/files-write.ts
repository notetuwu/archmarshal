// What Drive writes besides moving things around (files.ts): a text saved, an upload streamed to the disk, and a
// file shown in the computer's own file manager.
import { execFile } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Readable } from "node:stream";
import { PathError, resolve, resolveDir, segments, uniqueName } from "./safe";

/** Hand the path to the computer's own file manager: Windows' Explorer, else xdg-open. A file is pointed at
 *  (selected in its folder), a folder is opened. */
export async function reveal(file: string): Promise<void> {
  let isDir = false;
  try {
    isDir = fs.statSync(file).isDirectory();
  } catch {
    /* gone: open what was there anyway */
  }
  await new Promise<void>((ok) => {
    if (process.platform === "win32") execFile("explorer.exe", isDir ? [file] : [`/select,${file}`], () => ok());
    else execFile("xdg-open", [file], () => ok());
  });
}

/** Write text into a file of the folder `rel`. With `create`: a new file under `name` (a taken name gets " (2)",
 *  as an upload does). Without: the file `name` must already be there, and its text is replaced. A bad name or a
 *  path out is refused before anything is written. */
export async function writeText(
  root: string,
  rel: string,
  name: string,
  content: string,
  create: boolean,
): Promise<string> {
  const dir = resolveDir(root, rel);
  const clean = String(name || "").trim();
  const parts = segments(clean);
  if (parts.length !== 1) throw new PathError("That isn't a plain file name.");
  if (typeof content !== "string" || content.length > 20 * 1024 * 1024) throw new PathError("That text is too large.");
  if (create) {
    const target = path.join(dir, uniqueName(dir, clean));
    await fsp.writeFile(target, content);
    return path.basename(target);
  }
  const target = resolve(root, path.posix.join(rel || ".", clean));
  let st: fs.Stats | null = null;
  try {
    st = await fsp.stat(target);
  } catch {
    /* not there */
  }
  if (!st || !st.isFile()) throw new PathError(`"${clean}" isn't there.`);
  await fsp.writeFile(target, content);
  return path.basename(target);
}

/** Write an upload into `rel` under `name`, streamed (large files go straight to the disk). A name already taken
 *  gets " (2)". A bad name or a path out is refused before anything is written. */
export async function saveUpload(
  root: string,
  rel: string,
  name: string,
  body: Readable,
): Promise<{ name: string; size: number }> {
  const dir = resolveDir(root, rel);
  const clean = String(name || "").trim() || "upload";
  const parts = segments(clean);
  if (parts.length !== 1) throw new PathError("That isn't a plain file name.");
  const target = path.join(dir, uniqueName(dir, clean));
  await new Promise<void>((ok, err) => {
    const out = fs.createWriteStream(target);
    body.on("error", (e) => {
      out.destroy();
      fs.rm(target, { force: true }, () => {});
      err(e);
    });
    out.on("error", (e) => {
      body.destroy();
      err(e);
    });
    out.on("close", () => ok());
    body.pipe(out);
  });
  const st = await fsp.stat(target);
  return { name: path.basename(target), size: st.size };
}
