// What is never shared, whatever a share says: trash and recycle bins, Archmarshal's own data folders and where
// programs keep keys and sign-ins; and whether a folder is (or holds) one of the owner's drives.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../../store";
import { isPrivate, isPrivateRoot } from "../../drive/private";
import { drivesNow, fold } from "./file";
/** Whether a folder is one of the owner's drives, or holds one: a folder of a disk can be a drive of its own as well. */
export function holdsDrive(full: string): boolean {
  const real = (p: string) => {
    try {
      return fold(fs.realpathSync.native(p));
    } catch {
      return fold(path.resolve(p));
    }
  };
  const top = real(full);
  return drivesNow().some((d) => {
    const p = real(String(d.path || ""));
    return p === top || p.startsWith(top + path.sep);
  });
}

// What no guest ever gets, whatever is shared: the drive's trash and the disk's own recycle bin (the owner's deleted
// files, those of folders a guest has no access to included; a whole disk may be shared) and Archmarshal's own data folder (its keys, chats, and the sessions of this very server).
const BINS = /^(\.trash|\$recycle\.bin|recycler|system volume information|\.trashes|\.trash-\d+)$/i;
let own = "";
/** Whether a folder is Archmarshal's data: this copy's, or another's on this computer (known by the files in it).
 *  Remembered for a minute. */
const known = new Map<string, { own: boolean; at: number }>();
function ownData(dir: string): boolean {
  try {
    own ||= fold(fs.realpathSync.native(DATA));
  } catch {
    /* not made yet */
  }
  if (fold(dir) === own) return true;
  const had = known.get(dir);
  if (had && Date.now() - had.at < 60_000) return had.own;
  const has = (f: string) => fs.existsSync(path.join(dir, f));
  const is = has("settings.json") && ["running.json", "remote.json", "google.json", "drive-shares.json"].some(has);
  if (known.size > 20_000) known.clear();
  known.set(dir, { own: is, at: Date.now() });
  return is;
}
/** True for a path of a drive (its real spelling, safe.ts's canonicalRel) that is never shared: deleted files,
 *  Archmarshal's data, and where programs keep keys and sign-ins (server/drive/private.ts). */
export function neverShared(root: string, at: string): boolean {
  const parts = at.split("/").filter(Boolean);
  if (parts.some((x) => BINS.test(x))) return true;
  let dir = fs.realpathSync.native(root);
  if (isPrivateRoot(dir)) return true;
  // (The drive itself may sit inside the data folder.)
  for (let d = dir; ; d = path.dirname(d)) {
    if (ownData(d)) return true;
    if (path.dirname(d) === d) break;
  }
  for (const x of parts) {
    dir = path.join(dir, x);
    if (isPrivate(x, dir) || ownData(dir)) return true;
  }
  return false;
}

/** The same for one entry of a folder that isn't kept back itself (`folder`: its real path): a listing asks this for
 *  every entry, so it doesn't start from the drive's top each time. */
export const neverSharedIn = (folder: string, name: string, dir: boolean): boolean =>
  BINS.test(name) || isPrivate(name, path.join(folder, name)) || (dir && ownData(path.join(folder, name)));
