// Where an upload, or a new version of a file, goes: checked from the start at its beginning and again while it goes on.
import fs from "node:fs";
import path from "node:path";
import { folderIn, inLink, mayDo, mayUpload, placeIn } from "../access";
import { failTry, mayTry } from "../tokens";
import { refusedFolder, refusedName } from "../upload-names";
import { no, type Ask } from "./reply";
import { pick, urlOf, visitorOf } from "./visitor";
/** Where an upload goes, if its guest may add files there. `first`: the upload's beginning, where a wrong link for apps
 *  counts as a failed try, as in answer() (not the checks while it goes on: a link revoked meanwhile isn't a guess). */
export function uploadTo(a: Ask, first = false) {
  const url = urlOf(a),
    { g, app } = visitorOf(a);
  if (a.bearer !== undefined && !app && first) {
    const client = String(a.client);
    if (!mayTry(client)) throw no(429, "Too many tries. Wait a minute.");
    failTry(client);
  }
  if (!g || !g.shares.length)
    throw no(
      401,
      a.bearer !== undefined
        ? "This link for apps isn't valid (any more). Ask for a new one."
        : "Sign in with your invite link or a code.",
    );
  const who = app ? app.who : g.email;
  try {
    const s = pick(g, app, url);
    if (!s) throw no(404, "That isn't shared with you.");
    const at = folderIn(g, s, app ? inLink(app, url.searchParams.get("dir")) : url.searchParams.get("dir") || "");
    if (at.file || !mayUpload(g, s.drive, at.root, at.at)) throw no(403, "You can only look here, not upload.");
    if (refusedFolder(at.inside)) throw no(403, "Files can't be added to this folder.");
    return {
      who,
      quota: app ? app.quota : g.email,
      actor: app ? app.who : `guest:${g.email}`,
      s,
      at,
      name: url.searchParams.get("name") || "",
    };
  } catch (e) {
    throw Object.assign(e as Error, { who });
  }
}

/** Where a new version of a file goes (PUT /api/drive/file), if this link for apps may put it there: only a link, only a
 *  .json file that's there and isn't kept from it, only where it may add files AND delete (a new version takes the old
 *  one's place, so it needs both rights; the old one goes to the drive's trash). */
export function updateTo(a: Ask, first = false) {
  const url = urlOf(a),
    { g, app } = visitorOf(a);
  if (a.bearer !== undefined && !app && first) {
    const client = String(a.client);
    if (!mayTry(client)) throw no(429, "Too many tries. Wait a minute.");
    failTry(client);
  }
  if (a.bearer !== undefined && (!g || !app))
    throw no(401, "This link for apps isn't valid (any more). Ask for a new one.");
  if (!g || !app) throw no(403, "Only a link for apps saves new versions of files.");
  const who = app.who;
  try {
    const s = pick(g, app, url);
    if (!s) throw no(404, "That isn't shared with you.");
    const at = placeIn(g, s, inLink(app, url.searchParams.get("path")));
    if (at.file || !at.inside || at.rel === inLink(app, "")) throw no(400, "That isn't a file.");
    let st: fs.Stats | null = null;
    try {
      st = fs.lstatSync(at.full);
    } catch {
      /* not there */
    }
    if (!st?.isFile()) throw no(404, "That file isn't there.");
    const name = path.basename(at.full);
    if (!/\.json$/i.test(name) || refusedName(name)) throw no(403, "Only .json files can be saved anew from here.");
    if (refusedFolder(at.inside.split("/").slice(0, -1).join("/")))
      throw no(403, "Nothing in this folder can be changed from here.");
    if (!mayUpload(g, s.drive, at.root, at.at) || !mayDo(g, "delete", s.drive, at.root, at.at))
      throw no(403, "This link may not replace files here.");
    return { who, quota: app.quota, actor: app.who, s, at, name };
  } catch (e) {
    throw Object.assign(e as Error, { who });
  }
}
