// What a share is about on the disk: the folder or file a drive id and path name, checked through safe.ts, and
// whether one folder covers another.
import fs from "node:fs";
import { isSystemDisk } from "../../drive/private";
import { canonicalRel, resolve, segments } from "../../drive/safe";
import { driveRoot } from "./file";
import { neverShared } from "./never";
import { fidOf } from "./ids";
import type { ShareRecord } from "../../../shared/drive-share";
/** True when the folder `a` (a drive-relative path, "" for a drive's top) is the folder `b` or holds it: a share of
 *  `a` covers `b` and everything under it, so a guest's access to a path is the union of the shares of their address
 *  whose folder covers that path. Both go through safe.ts's segments, so ".." and the like refuse. */
export function covers(a: unknown, b: unknown): boolean {
  const x = segments(a).join("/"),
    y = segments(b).join("/");
  return !x || y === x || y.startsWith(`${x}/`);
}
/** True when a share's folder sits strictly inside another share's folder of the same drive (the one it is inherited
 *  from): the share is not a root of its guest's view, it is merged into the folder above it. */
export function containedIn(share: ShareRecord, other: ShareRecord): boolean {
  return (
    other.drive === share.drive &&
    other.id !== share.id &&
    covers(other.rel, share.rel) &&
    segments(other.rel).join("/") !== segments(share.rel).join("/")
  );
}

/** The folder or file a drive id and a path inside it name, checked through safe.ts (links and junctions refused,
 *  nothing above the drive reachable). An error saying which part is gone or isn't a folder or file. */
export function targetOf(driveId: string, rel: string): { full: string; dir: boolean } {
  // (The drive's own path is the person's to give; the path inside it goes through safe.ts, so it can never leave
  // the drive — and resolve() refuses links and junctions on the way.)
  const full = resolve(driveRoot(driveId), segments(rel).join("/"));
  let st: fs.Stats | null = null;
  try {
    st = fs.statSync(full);
  } catch {
    /* not there */
  }
  if (!st) throw Object.assign(new Error("That folder isn't there."), { status: 409 });
  return { full, dir: st.isDirectory() };
}

/** The folder a share is about. An error when the drive is gone or the folder isn't there any more (the share then
 *  answers with that, on every request). A share of a file has no folder: this refuses it (its file answers). */
export function shareFolder(share: ShareRecord): string {
  const t = shareTarget(share);
  if (!t.dir) throw Object.assign(new Error("The shared folder isn't there any more."), { status: 409 });
  return t.full;
}

/** What a share is about: its folder, or its file when the share names one (a file share is read, never uploaded
 *  to). The same check the share itself went through; the error when the drive or the thing is gone any more. */
export function shareTarget(share: ShareRecord): { full: string; dir: boolean } {
  const gone = (why = "The shared folder isn't there any more.") => Object.assign(new Error(why), { status: 409 });
  let t: { full: string; dir: boolean };
  try {
    t = targetOf(share.drive, share.rel);
  } catch (e) {
    throw gone((e as Error).message.includes("drive") ? "That share's drive isn't set up any more." : undefined);
  }
  // (Another folder under the name of the one that was shared isn't shared. Files go by their name alone: many programs
  // save by putting a new file in the old one's place.)
  // (Nor the whole disk the system is on, should one have been made a drive and shared before it couldn't be.)
  if (isSystemDisk(t.full)) throw gone("That disk can't be shared.");
  // (Nor a folder that took the name of a file that was shared: until 2026-12-15 everything in it was.)
  if (share.file && t.dir) throw gone("The shared file isn't there any more.");
  if (share.fid) {
    const now = fidOf(t.full);
    if (!t.dir || (now && now !== share.fid)) throw gone();
  }
  return t;
}

/** A folder the owner may make a link for apps to (applinks.ts): checked as createShare checks a share — inside the
 *  drive, there, not the system's disk, never-shared nothing — and a folder. Its path as kept, and its number on the disk. */
export function shareableFolder(
  driveIn: unknown,
  relIn: unknown,
): { drive: string; rel: string; fid: string; full: string } {
  const drive = String(driveIn || "");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(drive)) throw Object.assign(new Error("Which drive?"), { status: 400 });
  let rel: string;
  try {
    rel = segments(relIn ?? "").join("/");
  } catch (e) {
    throw Object.assign(new Error((e as Error).message), { status: 400 });
  }
  const target = targetOf(drive, rel),
    root = driveRoot(drive);
  if (!target.dir) throw Object.assign(new Error("A link for apps is for a folder."), { status: 400 });
  if (isSystemDisk(target.full))
    throw Object.assign(
      new Error("That disk can't be shared: your system, programs and sign-ins are on it. Share single folders of it."),
      { status: 400 },
    );
  if (neverShared(root, canonicalRel(root, rel)))
    throw Object.assign(
      new Error(
        "That can't be shared: it's where passwords, keys or sign-ins are kept, Archmarshal's own data, or deleted files.",
      ),
      { status: 400 },
    );
  const fid = fidOf(target.full);
  if (!fid)
    throw Object.assign(
      new Error("That folder can't be told apart from others on its disk, so it can't have a link for apps."),
      { status: 400 },
    );
  return { drive, rel, fid, full: target.full };
}
