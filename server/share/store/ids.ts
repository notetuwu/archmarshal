// What a file or folder is whatever it's called (its number on the disk, when it was made), so an override stays
// with the folder it was set on when that is renamed or moved.
import fs from "node:fs";
import path from "node:path";
import { resolve, segments } from "../../drive/safe";
import { driveRoot, fold } from "./file";
import type { OverrideRecord } from "../../../shared/drive-share";
// Overrides: what one address gets at one path, apart from the shares (the same file's `overrides` list). An
// override's path is where it takes hold: it replaces the shares' union for that path and everything under it —
// "view" or "upload" say what the guest may do there, "none" says they may not. It never grants access on its own:
// a path is served only where a share covers it too (server/share/guest/).

// An override belongs to the folder it was set on, not to its name: it's kept with that folder's number on the disk
// (`fid`), and holds wherever the folder is found, so renaming or moving it in Explorer doesn't open it up. Its path
// holds too: a new folder under the old name is as closed as the old one was.

/** What a file or folder is, whatever it's called. `fid`: its number on its disk. `born`: for a file, when it was made, to the
 *  fraction of a second, which most programs keep when they save by putting a new file in the old one's place. Each ""
 *  when it can't be told. */
export interface Id {
  fid: string;
  born: string;
}
export function idOf(full: string): Id {
  try {
    const st = fs.lstatSync(full, { bigint: true });
    return {
      fid: st.ino ? `${st.dev}:${st.ino}` : "",
      born: st.isFile() && st.birthtimeNs > 0n ? `${st.dev}:${st.birthtimeNs}` : "",
    };
  } catch {
    return { fid: "", born: "" };
  }
}
export const fidOf = (full: string): string => idOf(full).fid;
/** What one request has looked up already: files and folders, a drive's real folder, and the override set at a folder. */
export interface Seen {
  ids: Map<string, Id>;
  tops: Map<string, string>;
  at: Map<string, OverrideRecord | null>;
}
export const newSeen = (): Seen => ({ ids: new Map(), tops: new Map(), at: new Map() });
/** Numbers a file had before are kept with when it was made: some disks give a number to another file later. */
const WAS_MAX = 10;
/** Whether the file or folder at `full` (`id`: what it is) is the one an override was set on, whatever it's called now. */
export function isOn(o: OverrideRecord, full: string, { fid, born }: Id): boolean {
  if (!fid) return false;
  if (o.fid === fid) return true;
  if (!o.born && !o.was?.length) return false;
  if (!born) return false;
  if (o.was?.includes(`${fid}|${born}`)) return true;
  // (By when it was made alone: only with its own place empty, and never where files made in the same moment, as a zip
  // unpacked, would be taken for it.)
  return (
    !!o.sole &&
    o.born === born &&
    path.extname(full).toLowerCase() === path.extname(o.rel).toLowerCase() &&
    !fs.existsSync(placeOf(o))
  );
}
/** Whether no other file in its folder was made at the same moment (in a very large folder: not looked at, so no). */
export function isSole(full: string, born: string): boolean {
  try {
    const dir = path.dirname(full),
      names = fs.readdirSync(dir);
    return (
      !!born &&
      names.length <= 5000 &&
      !names.some((n) => n !== path.basename(full) && idOf(path.join(dir, n)).born === born)
    );
  } catch {
    return false;
  }
}
/** The same for changing an override or taking it away: one whose own file is still in its place is about that one, not
 *  about another made at the same moment. */
export const isItself = (o: OverrideRecord, full: string, id: Id): boolean =>
  isOn(o, full, id) && (o.fid === id.fid || !fs.existsSync(placeOf(o)));
/** Where an override's file is a new one (a program saved it anew), it's the new one's as well. A folder isn't followed
 *  that way: another folder under the old name is another folder. */
export function followSaved(o: OverrideRecord): boolean {
  try {
    const full = resolve(driveRoot(o.drive), o.rel),
      { fid, born } = idOf(full);
    if (!fid || !born || (o.fid === fid && o.born === born)) return false;
    if (o.fid && !o.born && o.fid !== fid) return false; // (It was set on a folder: this file only has its name.)
    if (o.fid && o.born && o.fid !== fid) o.was = [`${o.fid}|${o.born}`, ...(o.was || [])].slice(0, WAS_MAX);
    o.fid = fid;
    o.born = born;
    o.sole = isSole(full, born);
    return true;
  } catch {
    return false;
  } // the drive or the path is gone
}
/** Where an override's path is on this computer, whichever drive it was set through ("" when that drive is gone). */
const places = new WeakMap<OverrideRecord, string>();
export function placeOf(o: OverrideRecord): string {
  let p = places.get(o);
  if (p === undefined) {
    try {
      p = fold(path.join(fs.realpathSync.native(driveRoot(o.drive)), ...segments(o.rel)));
    } catch {
      p = "";
    }
    places.set(o, p);
  }
  return p;
}
