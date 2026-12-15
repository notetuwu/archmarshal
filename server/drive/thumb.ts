// Image thumbnails for Drive, made with sharp and kept in data/drive-thumbs — never inside a drive.
// The cache key holds the file's size and time, so a changed picture gets a new thumbnail on its own.
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import sharp from "sharp";
import { resolve } from "./safe";

const SIZE = 360;

function cachePath(cacheDir: string, file: string, st: fs.Stats): string {
  const key = crypto.createHash("sha1").update(`${file}|${st.size}|${Math.round(st.mtimeMs)}`).digest("hex").slice(0, 24);
  return path.join(cacheDir, `${key}.jpg`);
}

/** The thumbnail of an image as a path to serve, or null when there is no cache folder or the file isn't an image.
 *  Made on the spot the first time (a second call finds it in the cache). */
export async function thumbnail(root: string, cacheDir: string, rel: string): Promise<string | null> {
  const file = resolve(root, rel);
  let st: fs.Stats;
  try { st = await fsp.stat(file); } catch { return null; }
  if (!st.isFile() || !["jpg", "jpeg", "png", "webp", "avif", "bmp", "gif", "tiff"].includes(path.extname(file).slice(1).toLowerCase())) return null;
  fs.mkdirSync(cacheDir, { recursive: true });
  const hit = cachePath(cacheDir, file, st);
  if (fs.existsSync(hit)) return hit;
  try {
    await sharp(file, { animated: false }).rotate().resize(SIZE, SIZE, { fit: "cover", withoutEnlargement: true }).jpeg({ quality: 82 }).toFile(hit + ".tmp");
    await fsp.rename(hit + ".tmp", hit);
  } catch { return null; } // a picture sharp can't read: no thumbnail, the file itself still opens
  return hit;
}