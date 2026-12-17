// A file of the folder read without holding up the server: its start only, or all of it up to a size, asynchronously
// (blame.ts, message.ts, review.ts, own.ts look at new files and line ends this way).
import fsp from "node:fs/promises";

/** At most `max` bytes from the start of a file, and its whole size; null when it isn't a file (a folder, gone). */
export async function fileStart(full: string, max: number): Promise<{ bytes: Buffer; size: number } | null> {
  const h = await fsp.open(full, "r").catch(() => null);
  if (!h) return null;
  try {
    const st = await h.stat();
    if (!st.isFile()) return null;
    const buf = Buffer.alloc(Math.min(st.size, max)),
      { bytesRead } = await h.read(buf, 0, buf.length, 0);
    return { bytes: buf.subarray(0, bytesRead), size: st.size };
  } catch {
    return null;
  } finally {
    await h.close().catch(() => {});
  }
}
