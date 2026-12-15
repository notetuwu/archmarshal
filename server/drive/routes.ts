// Drive: folders on this computer as a file explorer inside Archmarshal (src/drive/). Its routes, /api/drive/…, answer
// what main.ts lets through (this computer's own page, or a paired phone): every file request names a drive by its id
// and a path inside it, and safe.ts keeps that path inside the drive. Opening something in Explorer is this computer's
// alone.
//
//   GET    /api/drive/state                       → { drives, pinned }
//   GET    /api/drive/available                   → { available: ["C:\\", …] }   the disks that could be added whole
//   POST   /api/drive/drives  { name, path }      a folder (or a whole disk) as a drive
//   DELETE /api/drive/drives?id=                  (the folder stays on the disk)
//   POST   /api/drive/drives/rename { id, name }  · /drives/color { id, color }
//   POST   /api/drive/pin { drive, rel }          · /unpin?id=
//   GET    /api/drive/list?drive=&dir=&q=         → { entries }
//   GET    /api/drive/children?drive=&dir=        → { children }   (the folders only, for the tree)
//   POST   /api/drive/mkdir|rename|move|delete|write?drive=   (JSON)
//   POST   /api/drive/upload?drive=&dir=&name=    the file as the body, streamed
//   POST   /api/drive/reveal?drive= { path }      (this computer only)
//   GET    /api/drive/file?drive=&path=[&download=name]   with Range requests
//   GET    /api/drive/thumb?drive=&path=          a JPEG, cached in data/drive-thumbs
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { DATA } from "../store";
import { list, mkdir, move, rename, reveal, saveUpload, trash, writeText } from "./files";
import { PathError, resolve } from "./safe";
import { addDrive, addPin, availableDrives, driveOf, removeDrive, removePin, renameDrive, setColor, settings } from "./store";
import { thumbnail } from "./thumb";

class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

const TYPES: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif",
  ".bmp": "image/bmp", ".svg": "image/svg+xml", ".pdf": "application/pdf", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
  ".mkv": "video/x-matroska", ".m4v": "video/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg", ".m4a": "audio/mp4",
  ".txt": "text/plain; charset=utf-8", ".md": "text/plain; charset=utf-8", ".json": "text/plain; charset=utf-8", ".csv": "text/plain; charset=utf-8",
};

/** A file of a drive, with Range requests (a video can be seeked) and an optional download name. Pictures and the
 *  like show as themselves; anything that could run as a page (HTML, SVG's scripts) is sent as plain text or a
 *  download, never as a page of Archmarshal's address. */
async function serveFile(req: IncomingMessage, res: ServerResponse, file: string, download: string | null) {
  let st: fs.Stats;
  try { st = await fsp.stat(file); } catch { throw new HttpError(404, "That file isn't there."); }
  if (!st.isFile()) throw new HttpError(400, "That isn't a file.");
  const ext = path.extname(file).toLowerCase();
  const type = TYPES[ext] || "application/octet-stream";
  const head: Record<string, string | number> = {
    "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
    // (A file is never a page here: no scripts run from it, whatever it holds. A PDF goes without: the browser's PDF
    // viewer refuses a sandboxed one, and a PDF runs no page script anyway.)
    ...(ext === ".pdf" ? {} : { "Content-Security-Policy": "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'" }),
    "Content-Disposition": download ? `attachment; filename*=UTF-8''${encodeURIComponent(download)}` : "inline",
  };
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ""));
  if (m && (m[1] || m[2])) {
    const from = m[1] ? Number(m[1]) : st.size - Number(m[2]);
    let to = m[1] && m[2] ? Number(m[2]) : st.size - 1;
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to || from >= st.size) {
      res.writeHead(416, { "Content-Range": `bytes */${st.size}` });
      return void res.end();
    }
    to = Math.min(to, st.size - 1);
    res.writeHead(206, { ...head, "Content-Length": to - from + 1, "Content-Range": `bytes ${from}-${to}/${st.size}` });
    if (req.method === "HEAD") return void res.end();
    fs.createReadStream(file, { start: from, end: to }).pipe(res);
    return;
  }
  res.writeHead(200, { ...head, "Content-Length": st.size });
  if (req.method === "HEAD") return void res.end();
  fs.createReadStream(file).pipe(res);
}

const items = (b: any) => (Array.isArray(b?.items) ? b.items.map(String).slice(0, 500) : []);

/** /api/drive/…: false when it isn't one of them. `local`: the request is this computer's own page. */
export async function handleDrive(req: IncomingMessage, res: ServerResponse, url: URL, local: boolean, body: () => Promise<any>): Promise<boolean> {
  const p = url.pathname;
  if (!p.startsWith("/api/drive/")) return false;
  const json = (status: number, b: unknown) => { res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end(JSON.stringify(b)); };
  const m = req.method || "GET", q = url.searchParams, route = p.slice("/api/drive".length);
  const drive = () => driveOf(q.get("drive") || "");
  try {
    if (m === "GET" && route === "/state") return json(200, settings()), true;
    if (m === "GET" && route === "/available") return json(200, { available: availableDrives() }), true;
    if (m === "POST" && route === "/drives") { const b = await body(); return json(200, addDrive(String(b.name || ""), String(b.path || ""))), true; }
    if (m === "DELETE" && route === "/drives") { removeDrive(q.get("id") || ""); return json(200, settings()), true; }
    if (m === "POST" && route === "/drives/rename") { const b = await body(); renameDrive(String(b.id || ""), String(b.name || "")); return json(200, settings()), true; }
    if (m === "POST" && route === "/drives/color") { const b = await body(); setColor(String(b.id || ""), Number(b.color)); return json(200, settings()), true; }
    if (m === "POST" && route === "/pin") { const b = await body(); return json(200, addPin(String(b.drive || ""), String(b.rel || ""))), true; }
    if (m === "POST" && route === "/unpin") { removePin(q.get("id") || ""); return json(200, settings()), true; }

    if (m === "GET" && route === "/list") return json(200, { dir: q.get("dir") || "", entries: await list(drive().path, q.get("dir") || "", { q: q.get("q") || undefined }) }), true;
    if (m === "GET" && route === "/children") return json(200, { children: (await list(drive().path, q.get("dir") || "")).filter((e) => e.dir) }), true;
    if (m === "POST" && route === "/mkdir") { const b = await body(); return json(200, { name: await mkdir(drive().path, String(b.dir || ""), String(b.name || "")) }), true; }
    if (m === "POST" && route === "/rename") { const b = await body(); return json(200, { name: await rename(drive().path, String(b.dir || ""), String(b.from || ""), String(b.to || "")) }), true; }
    if (m === "POST" && route === "/move") {
      const b = await body(), names = items(b);
      if (!names.length) throw new HttpError(400, "Say what to move.");
      return json(200, { moved: await move(drive().path, String(b.from || ""), names, String(b.to || "")) }), true;
    }
    if (m === "POST" && route === "/delete") {
      const names = items(await body());
      if (!names.length) throw new HttpError(400, "Say what to delete.");
      return json(200, { moved: await trash(drive().path, names) }), true;
    }
    if (m === "POST" && route === "/write") { const b = await body(); return json(200, { name: await writeText(drive().path, String(b.dir || ""), String(b.name || ""), String(b.content ?? ""), b.create === true) }), true; }
    if (m === "POST" && route === "/upload") return json(200, await saveUpload(drive().path, q.get("dir") || "", q.get("name") || "", req)), true;
    if (m === "POST" && route === "/reveal") {
      if (!local) throw new HttpError(403, "That opens a window on the computer: only from the computer itself.");
      const b = await body();
      await reveal(resolve(drive().path, b.path));
      return json(200, { ok: true }), true;
    }
    if ((m === "GET" || m === "HEAD") && route === "/file") { await serveFile(req, res, resolve(drive().path, q.get("path")), q.get("download")); return true; }
    if (m === "GET" && route === "/thumb") {
      const hit = await thumbnail(drive().path, path.join(DATA, "drive-thumbs"), q.get("path") || "");
      if (!hit) throw new HttpError(404, "No thumbnail.");
      res.writeHead(200, { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=604800" });
      fs.createReadStream(hit).pipe(res);
      return true;
    }
    throw new HttpError(404, "Not found.");
  } catch (e) {
    if (res.headersSent || res.writableEnded) { res.end(); return true; }
    const err = e as Error & { status?: number };
    const status = e instanceof HttpError ? e.status : err.status === 409 ? 409 : e instanceof PathError ? 400 : err.message && /no folder|already a drive|isn't set up|needs a name|isn't allowed|isn't there/.test(err.message) ? 400 : 500;
    if (status === 500) console.error("[drive]", e);
    json(status, { error: err.message || String(e) });
    return true;
  }
}
