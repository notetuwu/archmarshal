// A guest's (or a link for apps') Drive: the shares as drives, a folder's list, a file, its thumbnail or preview,
// notes and folder colours, and the changes they may ask for (edits.ts).
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { DATA } from "../../store";
import { folderColours } from "../../drive/folder-colours";
import { getNote } from "../../drive/notes";
import { entryOf } from "../../drive/files";
import { thumbnail } from "../../drive/thumb";
import { GUEST_EDIT_ROUTES } from "../../../shared/drive-share";
import { etagOf } from "../etag";
import { folderIn, GONE, hidden, inLink, mayIn, placeIn, type AppVisitor, type Guest } from "../access";
import { touchLink } from "../applinks";
import { editAsked, guestEdit } from "../edits";
import { gate } from "../limits";
import { containedIn, touchShare } from "../store";
import { refusedFolder } from "../upload-names";
import { json, no, type Reply } from "./reply";
import { APP_ROUTES, NOTHING, pick } from "./visitor";
/** Thumbnails being made: two at once for all guests together, the rest wait. */
const work = gate(2, 300);
export async function drive(
  g: Guest,
  route: string,
  url: URL,
  method: string,
  body: unknown,
  app: AppVisitor | null = null,
): Promise<Reply> {
  const qp = url.searchParams,
    who = app ? app.who : g.email,
    good = (body: unknown) => json(200, body, who);
  const rel = (k: string) => (app ? inLink(app, qp.get(k)) : qp.get(k) || "");
  if (app && !APP_ROUTES.has(route)) return json(403, { error: "A link for apps can only read and upload." }, who);
  if (app && route === "/state" && method === "GET") {
    // (One drive: the link's folder as its top.)
    const at = folderIn(g, app.share, inLink(app, ""));
    return good({
      drives: [{ id: app.link.id, name: path.basename(at.full) || "Shared", path: "", color: "" }],
      pinned: [],
    });
  }
  if (route === "/state" && method === "GET") {
    const live = g.shares.flatMap((s) => {
      try {
        const at = placeIn(g, s, "");
        return [{ s, name: at.file || path.basename(at.full) || s.rel || "Shared" }];
      } catch {
        return [];
      }
    });
    return good({
      drives: live
        .filter(({ s }) => !live.some((o) => containedIn(s, o.s)))
        .map(({ s, name }) => ({ id: s.id, name, path: "", color: "" })),
      pinned: [],
    });
  }
  const s = pick(g, app, url);
  if (!s) return json(404, { error: "That isn't shared with you." }, who);
  try {
    if (app) touchLink(app.link.id);
    else touchShare(s.id);
  } catch (e) {
    console.error("[share]", (e as Error).message);
  } // (When they last came: not worth a refusal.)
  if ((route === "/list" || route === "/children") && method === "GET") {
    const at = folderIn(g, s, rel("dir")),
      folders = route === "/children",
      q = folders ? "" : qp.get("q") || "";
    if (at.file) {
      // (A share of one file: that file, and nothing of what lies beside it.)
      const e =
        at.rel || folders || !at.file.toLowerCase().includes(q.toLowerCase())
          ? null
          : await entryOf(at.folder, at.file);
      return good(folders ? { children: [] } : { entries: e ? [e] : [], upload: false, may: NOTHING });
    }
    const all = folders ? NOTHING : mayIn(g, s, at, refusedFolder(at.inside)),
      may = app ? { ...NOTHING, upload: all.upload } : all;
    return {
      do: "list",
      folder: at.folder,
      rel: at.rel,
      q,
      folders,
      upload: may.upload,
      may,
      who,
      ...(app ? { etags: true } : {}),
    };
  }
  if ((route === "/file" || route === "/thumb" || route === "/preview") && (method === "GET" || method === "HEAD")) {
    const at = placeIn(g, s, rel("path"));
    if (!at.rel || (app && at.rel === inLink(app, ""))) throw no(400, "That isn't a file.");
    const st = await fsp.stat(at.full).catch(() => null);
    if (!st?.isFile()) throw no(404, "That file isn't there.");
    if (route === "/preview") return { do: "preview", full: at.full, who };
    if (route === "/thumb") {
      const hit = await work(() =>
        thumbnail(at.folder, path.join(DATA, "drive-thumbs"), at.rel, qp.get("full") === "1", "guests"),
      );
      if (!hit) throw no(404, "No thumbnail.");
      return { do: "bytes", bytes: await fsp.readFile(hit), type: "image/jpeg", keep: 604800, who };
    }
    return { do: "file", full: at.full, download: !!qp.get("download"), who };
  }
  if (route === "/meta" && method === "GET") {
    // (A file's version without reading it: whether a program's copy is still the one on the disk.)
    const at = placeIn(g, s, rel("path"));
    if (!at.rel || (app && at.rel === inLink(app, ""))) throw no(400, "That isn't a file.");
    const st = await fsp.stat(at.full, { bigint: true }).catch(() => null);
    if (!st?.isFile()) throw no(404, "That file isn't there.");
    return good({ name: path.basename(at.full), size: Number(st.size), mtime: Number(st.mtimeMs), etag: etagOf(st) });
  }
  if (route === "/folder-colours" && method === "GET") {
    // (The owner's folder colours, at the guest's paths: those under the share's folder.)
    const top = placeIn(g, s, ""),
      out: Record<string, string> = {};
    for (const [k, v] of Object.entries(folderColours(s.drive))) {
      const r = top.file ? "" : top.at ? (k.startsWith(`${top.at}/`) ? k.slice(top.at.length + 1) : "") : k;
      if (r && !hidden(g, s.drive, top.root, k)) out[r] = v;
    }
    return good({ colours: out });
  }
  if (route === "/notes" && method === "GET") {
    const at = placeIn(g, s, qp.get("rel") || "");
    if (!fs.existsSync(at.full)) throw no(404, GONE);
    return good(getNote(s.drive, at.at));
  }
  if (route === "/activity" && method === "GET") return good({ events: [], lastOpened: 0 });
  if (route === "/opened" && method === "POST") return good({ ok: true });
  if (method === "POST" && GUEST_EDIT_ROUTES.includes(`/api/drive${route}`)) {
    // (Asked first without what it's about: the front reads that only once this guest may ask for it at all.)
    if (body === undefined) {
      editAsked(g, s, route);
      return { do: "body", who };
    }
    return good(await guestEdit(g, s, route, body));
  }
  return json(403, { error: "Guests can't change the folder." }, who);
}
