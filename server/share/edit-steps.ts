// The steps of a guest's change (edits.ts): the thing they asked to change checked, the place it would go, and the
// move itself, never over what's there.
import fs from "node:fs";
import fsp from "node:fs/promises";
import { PathError, segments } from "../drive/safe";
import type { GuestPower, ShareRecord } from "../../shared/drive-share";
import { mayDo, mayWhole, placeIn, WHOLE_MAX, type Budget, type Guest, type Place } from "./access";
import { holdsDrive } from "./store";
import { refusedFolder, refusedFolderName, refusedName } from "./upload-names";
export const no = (status: number, message: string) => Object.assign(new Error(message), { status });
export const fold = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
export const join = (a: string, b: string) => (a ? `${a}/${b}` : b);
/** The shared folder's sharing went along (followMove); the front may need to read elsewhere now. */
export const changed = () => {
  void import("./server").then((m) => m.sharesChanged()).catch(() => {});
};
export const named = (x: unknown): string => {
  const s = String(x ?? "").trim(),
    parts = segments(s);
  if (parts.length !== 1) throw new PathError("A plain name, not a path.");
  return parts[0];
};

/** A thing the guest asked to change, by its path in the share: there, not the share's own folder, not in a folder no
 *  guest changes, and theirs to change with this power (all of it, for a folder). */
export async function thing(
  g: Guest,
  s: ShareRecord,
  power: GuestPower,
  rel: string,
  budget: Budget = { left: WHOLE_MAX },
): Promise<Place & { dir: boolean }> {
  const at = placeIn(g, s, rel);
  if (at.file || !at.rel || !at.inside) throw no(403, "The shared folder itself can't be changed from here.");
  const st = await fsp.lstat(at.full).catch(() => null);
  if (!st || st.isSymbolicLink()) throw no(404, "That isn't there.");
  if (refusedFolder(at.inside.split("/").slice(0, -1).join("/")))
    throw no(403, "Nothing in this folder can be changed from here.");
  // (And in the folder it lies in: a share or an override that grants this on a folder is about what's in it. The folder
  // itself is the one above's, where the guest may only look.)
  if (
    !mayDo(g, power, s.drive, at.root, at.at) ||
    !mayDo(g, power, s.drive, at.root, at.at.split("/").slice(0, -1).join("/"))
  )
    throw no(403, refusal(power));
  if (st.isDirectory() && holdsDrive(at.full)) throw no(403, "That folder can't be changed from here. Ask the owner.");
  if (st.isDirectory()) await mayWhole(g, s, power, at, budget);
  return { ...at, dir: st.isDirectory() };
}
export const refusal = (p: GuestPower) =>
  ({
    delete: "You may not delete here.",
    rename: "You may not rename here.",
    move: "You may not move things here.",
    mkdir: "You may not make folders here.",
  })[p];
/** Where a thing would be under a new name: a name it may have, kept from no one, and free. */
export function spot(g: Guest, s: ShareRecord, dirRel: string, name: string, dir: boolean): Place {
  // (The same names an upload is refused under: a file renamed is a file added under that name.)
  if (dir) {
    const why = refusedFolderName(name);
    if (why) throw no(403, why);
  } else if (refusedName(name))
    throw no(
      403,
      "A file can't be given that name here: programs, code, names starting with a dot and names that hide what a file is aren't allowed.",
    );
  let at: Place;
  try {
    at = placeIn(g, s, join(dirRel, name));
  } catch {
    throw no(403, "That name can't be used here.");
  }
  if (fs.existsSync(at.full)) throw no(409, `There already is a "${name}" there.`);
  return at;
}

/** Moves a file or folder to a free place: never over what's there. A file by a hard link (refused at once when the
 *  name is taken) and then its old name away; a folder, or a file on a disk without links, by a rename after the check
 *  (inLine keeps other guests out meanwhile). */
export async function put(from: string, to: string, dir: boolean): Promise<void> {
  if (!dir) {
    try {
      await fsp.link(from, to);
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (code === "EEXIST") throw no(409, "That name is taken.");
      if (code !== "EPERM" && code !== "ENOTSUP" && code !== "EXDEV" && code !== "EINVAL" && code !== "ENOSYS") throw e;
      if (fs.existsSync(to)) throw no(409, "That name is taken.");
      await fsp.rename(from, to);
      return;
    }
    await fsp.unlink(from).catch(async (e) => {
      await fsp.unlink(to).catch(() => {});
      throw e;
    });
    return;
  }
  if (fs.existsSync(to)) throw no(409, "That name is taken.");
  await fsp.rename(from, to);
}
