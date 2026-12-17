// What the front sends for the desk's answers that are read from the disk here: a folder's list (what the desk's
// kept() leaves of it) and a file.
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { list } from "../../drive/files";
import { resolveDir } from "../../drive/safe";
import { sendFile } from "../../drive/send";
import { etagAt } from "../etag";
import type { Ask, Desk, Reply } from "../desk";
import { gate } from "../limits";
import { FILE_CSP, TYPES } from "./files";

/** Previews being made: two at once for all guests together, the rest wait. And folders being read: four (one of
 *  thousands of files is real work). */
export const work = gate(2, 300);
const reading = gate(4, 300);

/** A folder's list as the guest may see it, `r` being the desk's answer for request `ask`. */
export async function listed(r: Extract<Reply, { do: "list" }>, ask: Ask, desk: Desk) {
  const { folder, rel, q, folders, upload: up, may, etags } = r;
  const entries = await reading(async () => {
    const all = (await list(folder, rel, q ? { q } : {})).filter((e) => !folders || e.dir);
    return (
      await desk.kept(
        ask,
        all.map(({ name, dir }) => ({ name, dir })),
      )
    ).map((i) => all[i]);
  });
  // (A link for apps keeps files in step: each file's version, etag.ts.)
  const dir = etags ? resolveDir(folder, rel) : "";
  const listed = etags
    ? entries.map((e) => (e.dir ? e : { ...e, etag: etagAt(path.join(dir, e.name)) || "" }))
    : entries;
  return folders ? { children: listed } : { entries: listed, upload: up, may };
}

/** A file the desk let the guest have (`r`); the status it was answered with. */
export async function sendGuestFile(req: IncomingMessage, res: ServerResponse, r: Extract<Reply, { do: "file" }>) {
  // (A part of it when asked — a video seeks — and never a page: no scripts run from it, as the drive's own files.)
  const ext = path.extname(r.full).toLowerCase();
  return sendFile(
    req,
    res,
    r.full,
    {
      "Content-Type": TYPES[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
      ...((): Record<string, string> => {
        const e = etagAt(r.full);
        return e ? { ETag: `"${e}"` } : {};
      })(),
      "Content-Security-Policy": ext === ".pdf" ? "frame-ancestors 'self'" : FILE_CSP,
      ...(r.download
        ? { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(r.full))}` }
        : {}),
    },
    true,
  );
}
