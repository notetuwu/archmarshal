// Drive: folders on this computer as a file explorer inside Archmarshal (src/drive/). Its routes, /api/drive/…, answer
// what main.ts lets through (this computer's own page, or a paired phone): every file request names a drive by its id
// and a path inside it, and safe.ts keeps that path inside the drive. Opening something in Explorer is this computer's
// alone.
//
//   GET    /api/drive/state                       → { drives, pinned }
//   GET    /api/drive/available                   → { available: ["D:\\", …], system }   the disks that could be added whole, and the system's, which can't
//   POST   /api/drive/drives  { name, path }      a folder (or a whole disk) as a drive
//   DELETE /api/drive/drives?id=                  (the folder stays on the disk)
//   POST   /api/drive/drives/rename { id, name }  · /drives/color { id, color }   (the colour is #rrggbb)
//   POST   /api/drive/pin { drive, rel }          · /unpin?id=
//   GET    /api/drive/folder-colours?drive=[&rel=] → { colours } / { colour }   the colours folders wear
//   PUT    /api/drive/folder-colours { drive, rel, color } → { ok }   · DELETE …?drive=&rel= (back to none)
//   GET    /api/drive/list?drive=&dir=&q=         → { entries }
//   GET    /api/drive/children?drive=&dir=        → { children }   (the folders only, for the tree)
//   POST   /api/drive/mkdir|rename|move|delete|write?drive=   (JSON)
//   POST   /api/drive/upload?drive=&dir=&name=    the file as the body, streamed
//   POST   /api/drive/reveal?drive= { path }      (this computer only)
//   GET    /api/drive/file?drive=&path=[&download=name]   with Range requests
//   GET    /api/drive/thumb?drive=&path=[&full=1] a JPEG, cached in data/drive-thumbs (full: a HEIC picture whole)
//   GET    /api/drive/preview?drive=&path=        → DrivePreview   the sidebar's preview of a text, office file or zip (preview.ts)
//   GET    /api/drive/notes?drive=&rel=          → { text, updated }   one item's description
//   PUT    /api/drive/notes { drive, rel, text } → { ok }              (saves it; an activity event too)
//   GET    /api/drive/activity?drive=&rel=[&subtree=1] → { events, lastOpened }
//   POST   /api/drive/opened { drive, rel }      → { ok }   (the page says a file was opened or previewed)
import fsp from "node:fs/promises";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { DATA } from "../store";
import { activityFor, lastOpened, recordActivity, under } from "./activity";
import { list, mkdir, move, rename, reveal, saveUpload, trash, writeText } from "./files";
import { clearFolderColour, folderColour, folderColours, setFolderColour } from "./folder-colours";
import { getNote, NOTE_MAX, setNote } from "./notes";
import { SYSTEM_DISK } from "./private";
import { PathError, resolve, segments } from "./safe";
import {
  addDrive,
  addPin,
  availableDrives,
  driveOf,
  HEX,
  removeDrive,
  removePin,
  renameDrive,
  setColor,
  settings,
} from "./store";
import { preview } from "./preview";
import { sendFile } from "./send";
import { sharesChanged } from "../share/server";
import { followMove } from "../share/store";
import { thumbnail } from "./thumb";

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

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

const items = (b: any) => (Array.isArray(b?.items) ? b.items.map(String).slice(0, 500) : []);

/** /api/drive/…: false when it isn't one of them. `local`: the request is this computer's own page. */
export async function handleDrive(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  local: boolean,
  body: () => Promise<any>,
): Promise<boolean> {
  const p = url.pathname;
  if (!p.startsWith("/api/drive/")) return false;
  const json = (status: number, b: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(b));
  };
  const m = req.method || "GET",
    q = url.searchParams,
    route = p.slice("/api/drive".length);
  const drive = () => driveOf(q.get("drive") || "");
  try {
    if (m === "GET" && route === "/state") return (json(200, settings()), true);
    if (m === "GET" && route === "/available")
      return (json(200, { available: availableDrives(), system: SYSTEM_DISK }), true);
    if (m === "POST" && route === "/drives") {
      const b = await body();
      return (json(200, addDrive(String(b.name || ""), String(b.path || ""))), true);
    }
    if (m === "DELETE" && route === "/drives") {
      removeDrive(q.get("id") || "");
      return (json(200, settings()), true);
    }
    if (m === "POST" && route === "/drives/rename") {
      const b = await body();
      renameDrive(String(b.id || ""), String(b.name || ""));
      return (json(200, settings()), true);
    }
    if (m === "POST" && route === "/drives/color") {
      const b = await body();
      setColor(String(b.id || ""), b.color);
      return (json(200, settings()), true);
    }
    if (m === "POST" && route === "/pin") {
      const b = await body();
      return (json(200, addPin(String(b.drive || ""), String(b.rel || ""))), true);
    }
    if (m === "POST" && route === "/unpin") {
      removePin(q.get("id") || "");
      return (json(200, settings()), true);
    }

    // The colours folders wear (server/drive/folder-colours.ts): every colour of one drive, or one folder's; giving
    // one and taking one away. The colour is a hex string; the path goes through segments like every other path here.
    if (m === "GET" && route === "/folder-colours") {
      const d = drive(),
        rel = q.get("rel");
      if (rel === null || rel === "") return (json(200, { colours: folderColours(d.id) }), true);
      return (json(200, { colour: folderColour(d.id, segments(rel).join("/")) }), true);
    }
    if (m === "PUT" && route === "/folder-colours") {
      const b = await body(),
        d = driveOf(String(b.drive || ""));
      const rel = segments(b.rel).join("/");
      if (typeof b.color !== "string" || !HEX.test(b.color)) throw new HttpError(400, "A colour is #rrggbb.");
      setFolderColour(d.id, rel, b.color.toLowerCase());
      return (json(200, { ok: true }), true);
    }
    if (m === "DELETE" && route === "/folder-colours") {
      const d = drive();
      clearFolderColour(d.id, segments(q.get("rel") || "").join("/"));
      return (json(200, { ok: true }), true);
    }

    if (m === "GET" && route === "/list")
      return (
        json(200, {
          dir: q.get("dir") || "",
          entries: await list(drive().path, q.get("dir") || "", { q: q.get("q") || undefined }),
        }),
        true
      );
    if (m === "GET" && route === "/children")
      return (json(200, { children: (await list(drive().path, q.get("dir") || "")).filter((e) => e.dir) }), true);
    if (m === "POST" && route === "/mkdir") {
      const b = await body();
      return (json(200, { name: await mkdir(drive().path, String(b.dir || ""), String(b.name || "")) }), true);
    }
    if (m === "POST" && route === "/rename") {
      const b = await body(),
        d = drive();
      const to = await rename(d.path, String(b.dir || ""), String(b.from || ""), String(b.to || ""));
      // (Who it's shared with, and who it's closed to, goes along.)
      followMove(d.id, under(String(b.dir || ""), String(b.from || "")), under(String(b.dir || ""), to));
      void sharesChanged();
      // (The event stays with the thing under its new name, saying what it was called before.)
      recordActivity({
        drive: d.id,
        rel: under(String(b.dir || ""), to),
        what: "rename",
        detail: String(b.from || ""),
      });
      return (json(200, { name: to }), true);
    }
    if (m === "POST" && route === "/move") {
      const b = await body(),
        names = items(b),
        d = drive();
      if (!names.length) throw new HttpError(400, "Say what to move.");
      const moved = await move(d.path, String(b.from || ""), names, String(b.to || ""));
      for (const one of moved)
        followMove(d.id, under(String(b.from || ""), one.name), under(String(b.to || ""), one.to));
      void sharesChanged();
      for (const one of moved)
        recordActivity({
          drive: d.id,
          rel: under(String(b.to || ""), one.to),
          what: "move",
          detail: String(b.from || ""),
        });
      return (json(200, { moved: moved.map((x) => x.name) }), true);
    }
    if (m === "POST" && route === "/delete") {
      const names = items(await body()),
        d = drive();
      if (!names.length) throw new HttpError(400, "Say what to delete.");
      const moved = await trash(d.path, names);
      for (const rel of moved) recordActivity({ drive: d.id, rel, what: "delete" });
      return (json(200, { moved }), true);
    }
    if (m === "POST" && route === "/write") {
      const b = await body();
      return (
        json(200, {
          name: await writeText(
            drive().path,
            String(b.dir || ""),
            String(b.name || ""),
            String(b.content ?? ""),
            b.create === true,
          ),
        }),
        true
      );
    }
    if (m === "POST" && route === "/upload") {
      const d = drive(),
        dir = q.get("dir") || "";
      const out = await saveUpload(d.path, dir, q.get("name") || "", req);
      recordActivity({ drive: d.id, rel: under(dir, out.name), what: "upload" });
      return (json(200, out), true);
    }
    if (m === "POST" && route === "/reveal") {
      if (!local) throw new HttpError(403, "That opens a window on the computer: only from the computer itself.");
      const b = await body();
      await reveal(resolve(drive().path, b.path));
      return (json(200, { ok: true }), true);
    }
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
    // The sidebar's description, activity and "opened" (server/drive/notes.ts, activity.ts), behind the same check
    // as the rest of Drive: main.ts lets these through only from this computer's page or a paired phone.
    if (m === "GET" && route === "/notes") {
      const d = drive();
      return (json(200, getNote(d.id, segments(q.get("rel") || "").join("/"))), true);
    }
    if (m === "PUT" && route === "/notes") {
      const b = await body(),
        d = driveOf(String(b.drive || ""));
      const rel = segments(b.rel).join("/");
      if (typeof b.text !== "string") throw new HttpError(400, "A description is text.");
      if (b.text.length > NOTE_MAX)
        throw new HttpError(
          400,
          `That description is too long (${NOTE_MAX.toLocaleString("en-US")} characters at most).`,
        );
      const note = setNote(d.id, rel, b.text);
      recordActivity({ drive: d.id, rel, what: "desc" });
      return (json(200, { ok: true, updated: note.updated }), true);
    }
    if (m === "GET" && route === "/activity") {
      const d = drive();
      const rel = segments(q.get("rel") || "").join("/");
      return (
        json(200, { events: activityFor(d.id, rel, q.get("subtree") === "1"), lastOpened: lastOpened(d.id, rel) }),
        true
      );
    }
    if (m === "POST" && route === "/opened") {
      const b = await body(),
        d = driveOf(String(b.drive || ""));
      recordActivity({ drive: d.id, rel: segments(b.rel).join("/"), what: "open" });
      return (json(200, { ok: true }), true);
    }
    throw new HttpError(404, "Not found.");
  } catch (e) {
    if (res.headersSent || res.writableEnded) {
      res.end();
      return true;
    }
    const err = e as Error & { status?: number };
    const status =
      e instanceof HttpError
        ? e.status
        : [400, 403, 404, 409].includes(err.status || 0)
          ? err.status!
          : e instanceof PathError
            ? 400
            : err.message &&
                /no folder|already a drive|isn't set up|needs a name|isn't allowed|isn't there/.test(err.message)
              ? 400
              : 500;
    if (status === 500) console.error("[drive]", e);
    json(status, { error: err.message || String(e) });
    return true;
  }
}
