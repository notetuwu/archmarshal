// Which override holds for one address at a path: the one set there, or the nearest above it, a closed folder
// closing everything in it.
import fs from "node:fs";
import path from "node:path";
import { segments } from "../../drive/safe";
import { fold } from "./file";
import { idOf, isOn, newSeen, placeOf, type Seen } from "./ids";
import type { OverrideRecord } from "../../../shared/drive-share";
/** Whether an override gives anything beyond looking (an upload, or one of the powers). */
export const grants = (o: OverrideRecord): boolean => o.role === "upload" || (o.role !== "none" && !!o.may?.length);
/** How much an override gives: of two set on the same thing, the one that gives less holds. */
const strict = (o: OverrideRecord): number =>
  o.role === "none" ? 0 : 1 + (o.role === "upload" ? 1 : 0) + (o.may?.length || 0);
/** The override one address has at a path of a drive: the one set exactly there, or — when none is — the deepest of
 *  those above it (an override on a folder holds for the whole folder under it). But a folder that's closed ("none")
 *  closes everything in it, whatever is set further down. `null` when there's none: the shares' union answers. One folder can be in two drives (a disk, and a folder of it added as well): what was set through the
 *  other one holds too, also on a folder above this drive, but only to take away (what grants — an upload, a power — is for its own drive).
 *  `root` is the drive's folder and `at` the path in it, spelled as on the disk (safe.ts's canonicalRel).
 *  `seen` keeps what's been looked up between calls of one request (always with the same overrides). */
export function overrideAt(
  ovs: OverrideRecord[],
  drive: string,
  root: string,
  at: string,
  seen: Seen = newSeen(),
): OverrideRecord | null {
  const mine = ovs.filter((o) => o.drive === drive || !grants(o));
  if (!mine.length) return null;
  const parts = at.split("/").filter(Boolean);
  const strictest = (full: string, here: string | null): OverrideRecord | null => {
    const key = `${drive}|${here}|${full}`,
      had = seen.at.get(key);
    if (had !== undefined) return had;
    let id = seen.ids.get(full);
    if (!id) {
      id = full ? idOf(full) : { fid: "", born: "" };
      seen.ids.set(full, id);
    }
    const n = id.fid,
      hit =
        mine
          .filter((o) => {
            if (isOn(o, full, id)) return true;
            if (o.drive !== drive) return !!full && placeOf(o) === fold(full);
            if (here === null || fold(segments(o.rel).join("/")) !== here) return false;
            // (By its name alone, another folder never gets more than the share gives: only its closing holds.)
            return !grants(o) || !o.fid || !n;
          })
          .sort((a, b) => strict(a) - strict(b))[0] || null;
    seen.at.set(key, hit);
    return hit;
  };
  let top = seen.tops.get(root);
  if (top === undefined) {
    try {
      top = root && fs.realpathSync.native(root);
    } catch {
      top = "";
    }
    seen.tops.set(root, top);
  }
  let nearest: OverrideRecord | null = null;
  const closes = mine.some((o) => o.role === "none");
  for (let i = parts.length; i >= 0; i--) {
    const hit = strictest(top && path.join(top, ...parts.slice(0, i)), fold(parts.slice(0, i).join("/")));
    nearest ||= hit;
    if (nearest && (!closes || hit?.role === "none")) return hit || nearest;
  }
  for (let d = top; d && path.dirname(d) !== d;) {
    d = path.dirname(d);
    const hit = strictest(d, null);
    nearest ||= hit;
    if (nearest && (!closes || hit?.role === "none")) return hit || nearest;
  }
  return nearest;
}

/** The closed folder above a path (not the path's own), for one address; null when there's none. */
export function closedAbove(ovs: OverrideRecord[], drive: string, root: string, at: string): OverrideRecord | null {
  const parts = at.split("/").filter(Boolean);
  if (!parts.length) return null;
  const o = overrideAt(ovs, drive, root, parts.slice(0, -1).join("/"));
  return o?.role === "none" ? o : null;
}
