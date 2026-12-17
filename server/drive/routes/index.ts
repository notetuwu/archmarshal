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
//
// The parts: setup.ts (drives, pins, colours), items.ts (listing and changing), serve.ts (files, previews,
// thumbnails), side.ts (notes and activity), ctx.ts (what each gets).
import type { IncomingMessage, ServerResponse } from "node:http";
import { PathError } from "../safe";
import { driveOf } from "../store";
import { HttpError, type Ctx } from "./ctx";
import { setupRoutes } from "./setup";
import { itemRoutes } from "./items";
import { serveRoutes } from "./serve";
import { sideRoutes } from "./side";

/** The route groups, asked in turn: the first that knows the request answers it. */
const GROUPS = [setupRoutes, itemRoutes, serveRoutes, sideRoutes];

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
  const c: Ctx = { req, res, q, m, route, local, body, json, drive };
  try {
    for (const group of GROUPS) if (await group(c)) return true;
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
