// What a guest may reach, and where a path of theirs lands: the checks of the share server, all of them here and nowhere
// else. They're made in Archmarshal's own process (desk.ts), never in the one that answers the internet (front.ts).
//
// EVERY path goes through one place, placeIn(): safe.ts keeps it inside the share's folder, and then, by its real
// spelling on the disk, it must not be never-shared (the trash, Archmarshal's own data; store.ts) nor closed to this
// guest by a "none" override. Listings are filtered by the same check (kept()). A route that reads a path any other
// way is a hole. (Until 2026-12-15 there was a second, older set of routes here, and it had several.)
//
// What a guest may do at a path: the override there when there is one, else the union of their shares.
import fs from "node:fs";
import path from "node:path";
import { canonicalRel, resolve, resolveDir, segments } from "../drive/safe";
import {
  covers,
  driveRoot,
  fidOf,
  neverShared,
  neverSharedIn,
  newSeen,
  overrideAt,
  overridesOf,
  sharesWithEmail,
  shareTarget,
  type Seen,
} from "./store";
import { sessionEmail } from "./tokens";
import { linkOf, listLinks as listAllLinks, type AppLink, type AppLinkView } from "./applinks";
import type { GuestMay, GuestPower, OverrideRecord, ShareRecord } from "../../shared/drive-share";

const no = (status: number, message: string) => Object.assign(new Error(message), { status });
export const GONE = "That isn't there.";

/** The signed-in guest: the address their cookie signs in, the shares it reaches and the overrides over them (read
 *  fresh, every request — a share taken away or an override removed is gone from here at once). Null when the cookie
 *  isn't one of ours. */
export interface Guest {
  email: string;
  shares: ShareRecord[];
  overrides: OverrideRecord[];
  seen: Seen;
}
export function guestOf(cookie: string): Guest | null {
  const email = sessionEmail(cookie);
  return email ? { email, shares: sharesWithEmail(email), overrides: overridesOf(email), seen: newSeen() } : null;
}

/** The same guest as they stand now, for what waited since they were looked up (a change in line, edits.ts). */
export const guestNow = (email: string): Guest => ({
  email,
  shares: sharesWithEmail(email),
  overrides: overridesOf(email),
  seen: newSeen(),
});

/** A link for apps (applinks.ts) as a visitor: the guest it acts as (the owner's: a share of its folder with no address
 *  and no overrides), the one share it goes through, and the folder inside it (`prefix`) every path of its requests is
 *  under. Read fresh, every request, like guestOf: a guest's link whose share is gone opens nothing, and placeIn keeps
 *  their overrides on it. `who`: what the logs say (never the token). `quota`: whose day of uploads it counts in. Null
 *  when the token isn't one of ours (any more). */
export interface AppVisitor {
  g: Guest;
  link: AppLink;
  share: ShareRecord;
  prefix: string;
  who: string;
  quota: string;
}
export function appVisitor(token: string): AppVisitor | null {
  const link = linkOf(token);
  if (!link) return null;
  if (!link.by) {
    const share = ownerShare(link);
    if (!share) return null;
    return {
      g: { email: "", shares: [share], overrides: [], seen: newSeen() },
      link,
      share,
      prefix: "",
      who: "app:owner",
      quota: "app:owner",
    };
  }
  const shares = sharesWithEmail(link.by),
    share = shares.find((x) => x.id === link.share);
  if (!share || share.file) return null;
  // (Made to look only: everything that lets them do more is left out here, before any route asks what it may.)
  const look = <T extends { role: string; may?: unknown }>(x: T): T =>
    link.role !== "view" || x.role === "none" ? x : { ...x, role: "view", may: undefined };
  return {
    g: { email: link.by, shares: shares.map(look), overrides: overridesOf(link.by).map(look), seen: newSeen() },
    link,
    share: look(share),
    prefix: link.rel,
    who: `app:${link.by}`,
    quota: link.by,
  };
}

/** A path of a link's request, under its folder: its own `..` and the like are refused before it's put there. Every route
 *  takes a link's paths from here, so here a guest's link is held to the folder it was made for: another that took its
 *  name isn't it (the owner's link and a share's own folder are held to theirs by shareTarget). */
export function inLink(app: AppVisitor, given: string | null): string {
  const { link } = app;
  if (link.by && link.rel) {
    let now = "";
    try {
      now = fidOf(resolve(shareTarget(app.share).full, link.rel));
    } catch {
      /* gone */
    }
    if (!link.fid || now !== link.fid) throw no(404, "The folder of this link isn't shared any more.");
  }
  return [...segments(app.prefix), ...segments(given || "")].join("/");
}

/** The owner's link for apps as the share it acts as: its folder, "view" or "upload", no address, nothing more. */
export function ownerShare(link: AppLinkView): ShareRecord | null {
  if (link.by || !link.drive || !link.fid) return null;
  return {
    id: link.id,
    drive: link.drive,
    rel: link.rel,
    email: "",
    role: link.role === "upload" || link.role === "edit" ? "upload" : "view",
    ...(link.role === "edit" ? { may: ["delete" as const] } : {}),
    created: link.created,
    lastSeen: link.lastUsed,
    fid: link.fid,
  };
}
/** Every owner's link for apps as a share (what the front may read, front.ts). */
export const ownerShares = (): ShareRecord[] => listAllLinks().flatMap((l) => ownerShare(l) || []);

/** Whether a path of a drive (its real spelling) is kept from this guest: never shared with anyone, or closed to them. */
export function hidden(g: Guest, drive: string, root: string, at: string): boolean {
  return neverShared(root, at) || overrideAt(g.overrides, drive, root, at, g.seen)?.role === "none";
}
/** Whether this guest may add files at a path of a drive: the override there says, else the union of their shares. */
export function mayUpload(g: Guest, drive: string, root: string, at: string): boolean {
  const o = overrideAt(g.overrides, drive, root, at, g.seen);
  return o
    ? o.role === "upload"
    : g.shares.some((x) => x.drive === drive && x.role === "upload" && covers(x.rel, at) && holds(x));
}
/** Whether this guest may do one of the powers (delete, rename, move, mkdir) at a path of a drive: the override there
 *  says (its own `may`, whatever the shares give), else the union of their folder shares that grant it. */
export function mayDo(g: Guest, power: GuestPower, drive: string, root: string, at: string): boolean {
  const o = overrideAt(g.overrides, drive, root, at, g.seen);
  return o
    ? o.role !== "none" && !!o.may?.includes(power)
    : g.shares.some((x) => x.drive === drive && !x.file && !!x.may?.includes(power) && covers(x.rel, at) && holds(x));
}
/** Everything a guest may do in a folder of theirs (its listing tells the page). */
export function mayIn(g: Guest, s: ShareRecord, at: Place, refused: boolean): GuestMay {
  const can = (p: GuestPower) => !at.file && !refused && mayDo(g, p, s.drive, at.root, at.at);
  return {
    upload: !at.file && !refused && mayUpload(g, s.drive, at.root, at.at),
    delete: can("delete"),
    rename: can("rename"),
    move: can("move"),
    mkdir: can("mkdir"),
  };
}
/** The most a folder may hold for a guest to delete, rename or move it whole — all the folders of one request together
 *  (`budget`), so one request can't have this computer walk 200 large folders. */
export const WHOLE_MAX = 5000;
export interface Budget {
  left: number;
}
/** Whether a guest may delete, rename or move a folder whole (`at`, a folder of theirs): only when they may do so with
 *  everything in it as well — nothing in it is kept from them (never shared, or closed by an override) and no override
 *  further down takes that power away. Otherwise they'd take along what they may not touch. Links in it aren't
 *  followed (they go along as links). An error saying why not. */
export async function mayWhole(
  g: Guest,
  s: ShareRecord,
  power: GuestPower,
  at: Place,
  budget: Budget = { left: WHOLE_MAX },
): Promise<void> {
  const top = path.join(fs.realpathSync.native(at.root), at.at);
  let seen = 0;
  const walk = async (dir: string, rel: string): Promise<void> => {
    let list: fs.Dirent[];
    try {
      list = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      throw no(409, "That folder can't be read through.");
    }
    for (const e of list) {
      if (--budget.left < 0) throw no(403, "That holds too much to change at once from here. Ask the owner.");
      ++seen;
      if (seen % 100 === 0) await breathe();
      const isDir = e.isDirectory(),
        here = rel ? `${rel}/${e.name}` : e.name;
      if (neverSharedIn(dir, e.name, isDir) || !mayDo(g, power, s.drive, at.root, here))
        throw no(403, "Something in that folder isn't yours to change, so the folder can't be either.");
      if (isDir) await walk(path.join(dir, e.name), here);
    }
  };
  await walk(top, at.at);
}
/** Whether a share still stands: its folder is there, and is the one that was shared (not another that took its name). */
const holds = (s: ShareRecord): boolean => {
  try {
    shareTarget(s);
    return true;
  } catch {
    return false;
  }
};

/** Where a guest's path lands under one of their shares. THE check of this server: every route takes its path from
 *  here. `full` is what's opened; `at` the path in the drive and `inside` the one under the share, as the disk spells
 *  them; `root` the drive's folder; `folder` and `rel` the share's folder and the path as asked; `file` the one file of a
 *  file share (which holds nothing else). Throws when the path leaves the share or is kept from them ("isn't there",
 *  the same as for one that really isn't). */
export interface Place {
  full: string;
  at: string;
  inside: string;
  root: string;
  folder: string;
  rel: string;
  file: string | null;
}
export function placeIn(g: Guest, s: ShareRecord, given: string): Place {
  const t = shareTarget(s),
    root = driveRoot(s.drive),
    rel = segments(given).join("/"),
    top = canonicalRel(root, s.rel);
  if (!t.dir) {
    const name = path.basename(t.full);
    if ((rel && rel !== name) || hidden(g, s.drive, root, top)) throw no(404, GONE);
    return { full: t.full, at: top, inside: "", root, folder: path.dirname(t.full), rel, file: name };
  }
  const full = resolve(t.full, rel); // (Refuses what leaves the share's folder, and links.)
  const at = canonicalRel(root, [...segments(s.rel), ...segments(rel)].join("/"));
  if (hidden(g, s.drive, root, at)) throw no(404, GONE);
  return { full, at, inside: top ? at.slice(top.length + 1) : at, root, folder: t.full, rel, file: null };
}

/** The same, for a folder that must be there. */
export function folderIn(g: Guest, s: ShareRecord, given: string): Place {
  const at = placeIn(g, s, given);
  if (!at.file) resolveDir(at.folder, at.rel);
  return at;
}

const breathe = () => new Promise<void>((go) => setImmediate(go));
/** Which entries of a folder (`at`) this guest may know of: their places in `entries`. */
export async function kept(
  g: Guest,
  s: ShareRecord,
  at: Place,
  entries: { name: string; dir: boolean }[],
): Promise<number[]> {
  const out: number[] = [],
    folder = path.join(fs.realpathSync.native(at.root), at.at);
  for (const [i, e] of entries.entries()) {
    if (i % 100 === 99) await breathe(); // (Others get their turn in between.)
    if (
      !neverSharedIn(folder, e.name, e.dir) &&
      overrideAt(g.overrides, s.drive, at.root, at.at ? `${at.at}/${e.name}` : e.name, g.seen)?.role !== "none"
    )
      out.push(i);
  }
  return out;
}
