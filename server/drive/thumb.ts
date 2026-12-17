// Image thumbnails for Drive, kept in data/drive-thumbs — never inside a drive. They're drawn in a locked process of their
// own (pictures.ts): a picture may be one a guest uploaded, and nothing here looks inside it.
// The cache key holds the file's size and time, so a changed picture gets a new thumbnail on its own.
// HEIC/HEIF pictures (iPhones') have a thumbnail too, and with `full` a JPEG of the whole picture (at most 2560 on its
// longer side) for the viewer, which can't show HEIC itself.
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { drawJpeg, PIXELS_MAX, type Whose } from "./pictures";
import { resolve } from "./safe";

export { PIXELS_MAX };
const SIZE = 360,
  FULL_SIDE = 2560;
/** A picture file larger than this gets no thumbnail: it's read whole. (A phone's HEIC is a few MB.) */
const BYTES_MAX = 100 * 1024 * 1024,
  HEIC_MAX = 64 * 1024 * 1024;

/** What the thumbnails may take together: past it those not looked at for longest go. (Until 2026-12-15 they were kept for
 *  good, also of pictures long gone: a guest could fill the disk Archmarshal is on with them.) */
export const CACHE = { max: 1024 ** 3, every: 200, keepFree: 2 * 1024 ** 3 };
let made = 0,
  trimming = false;
export async function trimThumbs(dir: string): Promise<void> {
  if (trimming) return;
  trimming = true;
  try {
    const files: { file: string; size: number; at: number }[] = [];
    for (const n of await fsp.readdir(dir)) {
      const file = path.join(dir, n),
        st = await fsp.stat(file).catch(() => null);
      if (st?.isFile()) files.push({ file, size: st.size, at: st.mtimeMs });
    }
    let all = files.reduce((n, f) => n + f.size, 0);
    if (all <= CACHE.max) return;
    for (const f of files.sort((a, b) => a.at - b.at)) {
      if (all <= CACHE.max * 0.8) break;
      await fsp.rm(f.file, { force: true }).then(
        () => {
          all -= f.size;
        },
        () => {},
      );
    }
  } catch {
    /* no cache yet */
  } finally {
    trimming = false;
  }
}
function roomIn(dir: string): boolean {
  try {
    const s = fs.statfsSync(dir);
    return s.bavail * s.bsize > CACHE.keepFree;
  } catch {
    return true;
  }
}

function cachePath(cacheDir: string, file: string, st: fs.Stats, full = false): string {
  const key = crypto
    .createHash("sha1")
    .update(`${file}|${st.size}|${Math.round(st.mtimeMs)}${full ? "|full" : ""}`)
    .digest("hex")
    .slice(0, 24);
  return path.join(cacheDir, `${key}.jpg`);
}
const isHeic = (file: string) => /\.(heic|heif)$/i.test(file);
/** The same picture asked for twice at once is drawn once. */
const drawing = new Map<string, Promise<boolean>>();

/** The thumbnail of an image as a path to serve, or null when the file isn't an image or can't be read. Made on the spot
 *  the first time (a second call finds it in the cache). `full`: a HEIC picture whole, as a JPEG (only HEIC: other
 *  pictures the browser shows from the file itself). `whose`: who asks, the owner or a guest. */
export async function thumbnail(
  root: string,
  cacheDir: string,
  rel: string,
  full = false,
  whose: Whose = "owner",
): Promise<string | null> {
  const file = resolve(root, rel);
  let st: fs.Stats;
  try {
    st = await fsp.stat(file);
  } catch {
    return null;
  }
  const heic = isHeic(file);
  if (
    !st.isFile() ||
    (full && !heic) ||
    (!heic &&
      !["jpg", "jpeg", "png", "webp", "avif", "bmp", "gif", "tiff"].includes(path.extname(file).slice(1).toLowerCase()))
  )
    return null;
  fs.mkdirSync(cacheDir, { recursive: true });
  const hit = cachePath(cacheDir, file, st, full);
  if (fs.existsSync(hit)) {
    // (Looked at: it's among the last to go.)
    const now = new Date();
    void fsp
      .stat(hit)
      .then((h) => (now.getTime() - h.mtimeMs > 86_400_000 ? fsp.utimes(hit, now, now) : undefined))
      .catch(() => {});
    return hit;
  }
  if (st.size > (heic ? HEIC_MAX : BYTES_MAX) || !roomIn(cacheDir)) return null;
  const job =
    drawing.get(hit) ??
    (async () => {
      const tmp = `${hit}.tmp`;
      try {
        const jpeg = await drawJpeg(whose, {
          bytes: await fsp.readFile(file),
          heic,
          side: full ? FULL_SIDE : SIZE,
          square: !full,
        });
        await fsp.writeFile(tmp, jpeg);
        await fsp.rename(tmp, hit);
        if (made++ % CACHE.every === 0) void trimThumbs(cacheDir);
        return true;
      } catch {
        await fsp.rm(tmp, { force: true }).catch(() => {});
        return false;
      } // a picture that can't be read: no thumbnail, the file itself still downloads
    })().finally(() => drawing.delete(hit));
  drawing.set(hit, job);
  return (await job) ? hit : null;
}
