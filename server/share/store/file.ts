// The shares file itself (data/drive-shares.json) read and written whole, and the drives it names (data/drive.json):
// both read fresh on every call, so a share taken away fails on the very next request.
import fs from "node:fs";
import path from "node:path";
import { writeWhole } from "../../files";
import { DATA } from "../../store";
import { cleanPowers } from "../../../shared/drive-share";
import type { OverrideRecord, ShareRecord } from "../../../shared/drive-share";
const FILE = () => path.join(DATA, "drive-shares.json");
const DRIVES = () => path.join(DATA, "drive.json");
/** An address as shares know it: trimmed and lower-cased (the same address is one guest). */
export const cleanEmail = (email: unknown) =>
  String(email || "")
    .trim()
    .toLowerCase();
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface Store {
  shares: ShareRecord[];
  overrides: OverrideRecord[];
}
/** What's there, or nothing when there's no file yet. One that's there but can't be read is an error, never "nothing":
 *  written anew from nothing, every folder closed to someone would be open to them the next time it's shared. */
export function readAll(): Store {
  let raw: string;
  try {
    raw = fs.readFileSync(FILE(), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { shares: [], overrides: [] };
    throw damaged();
  }
  let s: any;
  try {
    s = JSON.parse(raw);
  } catch {
    throw damaged();
  }
  if (!Array.isArray(s?.shares) || !Array.isArray(s?.overrides)) throw damaged();
  {
    const sh = s.shares as unknown[],
      ov = s.overrides as any[];
    const shares = (sh as any[]).filter(
      (x): x is ShareRecord =>
        !!x && typeof x.id === "string" && typeof x.drive === "string" && typeof x.email === "string",
    );
    const overrides = ov.filter(
      (x): x is OverrideRecord =>
        !!x &&
        typeof x.id === "string" &&
        typeof x.drive === "string" &&
        typeof x.rel === "string" &&
        typeof x.email === "string",
    );
    // (Only powers this copy knows of are kept: one it doesn't know grants nothing.)
    for (const x of [...shares, ...overrides]) if (x.may !== undefined) x.may = cleanPowers(x.may);
    return { shares, overrides };
  }
}
const damaged = () =>
  Object.assign(
    new Error(
      "The list of what's shared is damaged, so nothing is shared right now. Settings → Sharing → Stop sharing starts it anew.",
    ),
    { status: 409, damaged: true as const },
  );
/** Whether the list is there but can't be read: nothing is shared then, and only Stop sharing (removeAllShares) helps. */
export function sharesDamaged(): boolean {
  try {
    readAll();
    return false;
  } catch {
    return true;
  }
}
export function writeAll(store: Store) {
  writeWhole(FILE(), JSON.stringify(store, null, 2));
}
export function drivesNow(): { id: string; path: string }[] {
  try {
    const d = JSON.parse(fs.readFileSync(DRIVES(), "utf8"));
    if (Array.isArray(d?.drives)) return d.drives;
  } catch {
    /* none */
  }
  return [];
}
/** The folder a drive is, by its id. */
export function driveRoot(driveId: string): string {
  const drive = drivesNow().find((x) => x.id === driveId);
  if (!drive) throw Object.assign(new Error("That drive isn't set up."), { status: 409 });
  return path.resolve(drive.path);
}
export const fold = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
