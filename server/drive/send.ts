// Sending a file of the disk as an answer, for Drive (routes.ts) and the share server (server/share/guest.ts). The file is
// opened before anything is answered, so one that can't be read (locked, not allowed, gone) is a plain refusal; and it
// is closed however the answer ends. (On 2026-12-15 a file that couldn't be opened ended the whole program, and every
// download broken off left its file open.)
import fsp from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { pipeline } from "node:stream";

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });

/** Answers with `file`: whole, or with `ranges` the part asked for (a video that's seeked), and only the head for HEAD.
 *  Throws an error with a `status` when it isn't there or can't be read; nothing has been answered then. Resolves with
 *  the status answered once the answer has begun. */
export async function sendFile(
  req: IncomingMessage,
  res: ServerResponse,
  file: string,
  headers: Record<string, string>,
  ranges = false,
): Promise<number> {
  const fh = await fsp.open(file, "r").catch((e: NodeJS.ErrnoException) => {
    throw e.code === "ENOENT" || e.code === "ENOTDIR"
      ? fail(404, "That file isn't there.")
      : e.code === "EISDIR"
        ? fail(400, "That isn't a file.")
        : fail(403, "That file can't be read right now.");
  });
  let handed = false;
  try {
    const st = await fh.stat();
    if (!st.isFile()) throw fail(400, "That isn't a file.");
    let start = 0,
      end = st.size - 1,
      status = 200;
    const m = ranges ? /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || "")) : null;
    if (m && (m[1] || m[2])) {
      start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
      if (m[1] && m[2]) end = Math.min(Number(m[2]), st.size - 1);
      if (start > end) {
        res.writeHead(416, { "Content-Range": `bytes */${st.size}` }).end();
        return 416;
      }
      status = 206;
    }
    res.writeHead(status, {
      ...headers,
      ...(ranges ? { "Accept-Ranges": "bytes" } : {}),
      ...(status === 206 ? { "Content-Range": `bytes ${start}-${end}/${st.size}` } : {}),
      "Content-Length": end - start + 1,
    });
    if (req.method === "HEAD" || end < start) {
      res.end();
      return status;
    }
    handed = true;
    pipeline(fh.createReadStream({ start, end }), res, () => {
      /* broken off: both ends are closed */
    });
    return status;
  } finally {
    if (!handed) await fh.close().catch(() => {});
  }
}
