// A signed-in guest's own links for apps: listed, made for one of their folders, and revoked.
import path from "node:path";
import { folderIn, placeIn, type Guest } from "../access";
import { addLink, listLinks, revokeLink } from "../applinks";
import { appLinkUrl } from "../mail";
import { fidOf } from "../store";
import { json, no, type Reply } from "./reply";
/** A signed-in guest's own links for apps (never through a link: a link makes no links).
 *    GET    /api/applinks                     → { links }   theirs, each with its folder's name
 *    POST   /api/applinks { drive, dir, label?, role? } → { link, applink }   a link to one folder of theirs, which they reach
 *                                               now; `role` "view": it only looks, whatever they may do themselves
 *    DELETE /api/applinks/:id                 → { ok }      revoked */
export async function appLinks(g: Guest, p: string, method: string, body: unknown): Promise<Reply> {
  const who = g.email,
    b = (body || {}) as { drive?: unknown; dir?: unknown; label?: unknown; role?: unknown };
  if (p === "/api/applinks" && method === "GET") {
    // (Its folder's name as the POST gave it, the share's own folder's too; "" only when the share or the folder is gone.)
    const nameOf = (share: string, rel: string) => {
      const s = g.shares.find((x) => x.id === share);
      if (!s) return "";
      try {
        return path.basename(placeIn(g, s, rel).full);
      } catch {
        return "";
      }
    };
    return json(200, { links: listLinks(who).map((l) => ({ ...l, name: nameOf(l.share || "", l.rel) })) }, who);
  }
  if (p === "/api/applinks" && method === "POST") {
    if (body === undefined) return { do: "body", who }; // (Signed in: now the front may read what they sent.)
    if (b.role !== undefined && b.role !== "view")
      throw no(400, 'A link for apps does what you may do, or only looks ("view").');
    const s = g.shares.find((x) => x.id === String(b.drive || ""));
    if (!s) throw no(404, "That isn't shared with you.");
    const at = folderIn(g, s, String(b.dir ?? ""));
    if (at.file) throw no(400, "A link for apps is for a folder.");
    const url = appLinkUrl("");
    if (!url) throw no(409, "This folder isn't reachable over the internet right now.");
    // (Held to this very folder, by its number on the disk: access.ts's inLink.)
    const fid = at.inside ? fidOf(at.full) : "";
    if (at.inside && !fid) throw no(409, "That folder can't have a link for apps.");
    const made = addLink({
      by: who,
      share: s.id,
      rel: at.inside,
      ...(fid ? { fid } : {}),
      ...(b.role === "view" ? { role: "view" as const } : {}),
      label: b.label,
    });
    return json(200, { link: appLinkUrl(made.token), applink: { ...made.link, name: path.basename(at.full) } }, who);
  }
  const one = p.match(/^\/api\/applinks\/([\w-]{1,40})$/);
  if (one && method === "DELETE") {
    if (!revokeLink(one[1], who)) throw no(404, "That link isn't here (any more).");
    return json(200, { ok: true }, who);
  }
  return json(404, { error: "Not found." }, who);
}
