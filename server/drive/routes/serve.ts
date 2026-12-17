// A drive's files sent: the file itself (with Range requests, never as a page), its preview and its thumbnail.
import fsp from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { DATA } from "../../store";
import { resolve } from "../safe";
import { preview } from "../preview";
import { sendFile } from "../send";
import { thumbnail } from "../thumb";
import { HttpError, type Ctx } from "./ctx";
const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".mkv": "video/x-matroska",
  ".m4v": "video/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".json": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
};

/** A file of a drive, with Range requests (a video can be seeked) and an optional download name. Pictures and the
 *  like show as themselves; anything that could run as a page (HTML, SVG's scripts) is sent as plain text or a
 *  download, never as a page of Archmarshal's address. */
async function serveFile(req: IncomingMessage, res: ServerResponse, file: string, download: string | null) {
  const ext = path.extname(file).toLowerCase();
  await sendFile(
    req,
    res,
    file,
    {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      // (A file is never a page here: no scripts run from it, whatever it holds. A PDF goes without: the browser's PDF
      // viewer refuses a sandboxed one, and a PDF runs no page script anyway.)
      ...(ext === ".pdf"
        ? {}
        : {
            "Content-Security-Policy":
              "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'",
          }),
      "Content-Disposition": download ? `attachment; filename*=UTF-8''${encodeURIComponent(download)}` : "inline",
    },
    true,
  );
}

/** The file, its preview and its thumbnail. False when the request isn't one of these. */
export async function serveRoutes({ req, res, q, m, route, json, drive }: Ctx): Promise<boolean> {
  if ((m === "GET" || m === "HEAD") && route === "/file") {
    await serveFile(req, res, resolve(drive().path, q.get("path")), q.get("download"));
    return true;
  }
  if (m === "GET" && route === "/preview") {
    const file = resolve(drive().path, q.get("path"));
    if (!(await fsp.stat(file).catch(() => null))?.isFile()) throw new HttpError(404, "No such file.");
    return (json(200, await preview(file)), true);
  }
  if (m === "GET" && route === "/thumb") {
    const hit = await thumbnail(
      drive().path,
      path.join(DATA, "drive-thumbs"),
      q.get("path") || "",
      q.get("full") === "1",
    );
    if (!hit) throw new HttpError(404, "No thumbnail.");
    await sendFile(req, res, hit, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=604800" });
    return true;
  }
  return false;
}
