// The picture behind the portal, as it's sent to a page: a large one (a PNG straight from a screenshot is often 4 MB)
// goes as a WebP of at most SIDE pixels on its longer side, made once in the pictures' locked process
// (drive/pictures.ts) and kept next to it as wallpaper-<which>.view.webp. It's made again when the picture is newer than
// it. The picture itself stays as it was set. A GIF goes as it is (it may move), and so does one that's small already.
import fsp from "node:fs/promises";
import path from "node:path";
import { drawJpeg } from "../drive/pictures";
import { DATA } from "../store";

/** Longer side of what's sent: a 1440p screen's width; it's drawn under frosted glass, often blurred. */
const SIDE = 2560;
/** Up to this many bytes, the picture goes as it is. */
const SMALL = 400_000;

/** What a page gets for /api/wallpaper/<which>.<ext>: the file to send and its type, or null when there's none. */
export interface WallFile {
  file: string;
  type: string;
  size: number;
}
const making = new Map<string, Promise<WallFile>>();

export const viewFile = (which: string) => path.join(DATA, `wallpaper-${which}.view.webp`);
const typeOf = (ext: string) => (ext.startsWith("jp") ? "image/jpeg" : `image/${ext}`);

export async function wallpaperFile(which: "dark" | "light", ext: string): Promise<WallFile | null> {
  const file = path.join(DATA, `wallpaper-${which}.${ext}`),
    st = await fsp.stat(file).catch(() => null);
  if (!st?.isFile()) return null;
  const orig: WallFile = { file, type: typeOf(ext), size: st.size };
  if (ext === "gif" || st.size <= SMALL) return orig;
  const view = viewFile(which),
    vst = await fsp.stat(view).catch(() => null);
  if (vst && vst.mtimeMs >= st.mtimeMs)
    return vst.size < st.size ? { file: view, type: "image/webp", size: vst.size } : orig;
  // (Several pages asking at once wait for the one being made.)
  const key = `${view}|${st.mtimeMs}`;
  let job = making.get(key);
  if (!job) {
    job = makeView(file, view, orig).finally(() => making.delete(key));
    making.set(key, job);
  }
  return job;
}

async function makeView(file: string, view: string, orig: WallFile): Promise<WallFile> {
  const tmp = `${view}.tmp`;
  try {
    const webp = await drawJpeg("owner", {
      bytes: await fsp.readFile(file),
      heic: false,
      side: SIDE,
      square: false,
      webp: true,
    });
    await fsp.writeFile(tmp, webp, { mode: 0o600 });
    await fsp.rename(tmp, view);
    return webp.length < orig.size ? { file: view, type: "image/webp", size: webp.length } : orig;
  } catch {
    // (One that can't be read here goes as it is: the browser may still show it.)
    await fsp.rm(tmp, { force: true }).catch(() => {});
    return orig;
  }
}
