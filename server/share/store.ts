// The shares themselves and the overrides over them, kept in data/drive-shares.json (the Archmarshal data folder,
// like server/store.ts and the drive's own store) as { shares, overrides }. Every read goes to the file: a share
// that was removed must fail on the very next request, so nothing here is cached in memory. A share names a drive by
// its id (server/drive/store.ts's drive.json, read fresh too) and the path of a folder or a file inside it; the path
// itself is resolved through server/drive/safe.ts, so a share can never name a path outside its drive.
import fs from "node:fs";
import path from "node:path";
import { writeWhole } from "../files";
import { DATA } from "../store";
import { isPrivate, isPrivateRoot, isSystemDisk } from "../drive/private";
import { canonicalRel, resolve, segments } from "../drive/safe";
import { dropInvites, dropSessions } from "./tokens";
import { dropLinks, followLinks } from "./applinks";
import {
  cleanPowers,
  type GuestPower,
  type OverrideRecord,
  type ShareRecord,
  type ShareRole,
} from "../../shared/drive-share";

const FILE = () => path.join(DATA, "drive-shares.json");
const DRIVES = () => path.join(DATA, "drive.json");
/** An address as shares know it: trimmed and lower-cased (the same address is one guest). */
export const cleanEmail = (email: unknown) =>
  String(email || "")
    .trim()
    .toLowerCase();
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Store {
  shares: ShareRecord[];
  overrides: OverrideRecord[];
}
/** What's there, or nothing when there's no file yet. One that's there but can't be read is an error, never "nothing":
 *  written anew from nothing, every folder closed to someone would be open to them the next time it's shared. */
function readAll(): Store {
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
function writeAll(store: Store) {
  writeWhole(FILE(), JSON.stringify(store, null, 2));
}

export const listShares = (): ShareRecord[] => numbered(readAll()).shares;
export const shareOf = (id: string): ShareRecord | null => listShares().find((x) => x.id === id) || null;
export const sharesWithEmail = (email: unknown): ShareRecord[] => {
  const e = cleanEmail(email);
  return listShares().filter((x) => x.email === e);
};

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
function targetOf(driveId: string, rel: string): { full: string; dir: boolean } {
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

function drivesNow(): { id: string; path: string }[] {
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
const fold = (s: string) => (process.platform === "win32" ? s.toLowerCase() : s);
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

/** The powers a share or an override is asked to grant (`undefined`: none were named); an error for a name that isn't one. */
function powersAsked(x: unknown): GuestPower[] | undefined {
  if (x === undefined || x === null) return undefined;
  const p = cleanPowers(x);
  if (!Array.isArray(x) || p.length !== x.length)
    throw Object.assign(new Error('What a guest may also do is a list of "delete", "rename", "move" and "mkdir".'), {
      status: 400,
    });
  return p;
}
const FILE_ONLY = () =>
  Object.assign(
    new Error("A file can only be looked at: share its folder to let them add, delete, rename or move things."),
    { status: 400 },
  );

/** A share for a folder or a file with an email: the same drive, path and address again only changes its role (and,
 *  when named, what else they may do). */
export function createShare(input: {
  drive: string;
  rel: string;
  email: unknown;
  role?: ShareRole;
  may?: unknown;
}): ShareRecord {
  const email = cleanEmail(input.email);
  if (!EMAIL_RE.test(email)) throw Object.assign(new Error("That email isn't a valid address."), { status: 400 });
  const drive = String(input.drive || "");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(drive)) throw Object.assign(new Error("Which drive?"), { status: 400 });
  const rel = segments(input.rel).join("/"); // refuses .., absolute paths, links: only paths inside the drive
  const target = targetOf(drive, rel); // the folder or file must be there to be shared
  const root = driveRoot(drive),
    at = canonicalRel(root, rel);
  if (isSystemDisk(target.full))
    throw Object.assign(
      new Error("That disk can't be shared: your system, programs and sign-ins are on it. Share single folders of it."),
      { status: 400 },
    );
  if (neverShared(root, at))
    throw Object.assign(
      new Error(
        "That can't be shared: it's where passwords, keys or sign-ins are kept, Archmarshal's own data, or deleted files.",
      ),
      { status: 400 },
    );
  const shut = overrideAt(overridesOf(email), drive, root, at);
  if (shut?.role === "none") throw closedAt(shut, email);
  // (A share of a file is its view of that one file: an upload has no meaning there, so it stays "view".)
  const role: ShareRole = target.dir ? (input.role === "upload" ? "upload" : "view") : "view";
  const may = powersAsked(input.may);
  if (may?.length && !target.dir) throw FILE_ONLY();
  const store = readAll();
  const same = store.shares.find((x) => x.drive === drive && x.rel === rel && x.email === email);
  const fid = target.dir ? fidOf(target.full) : "";
  if (same) {
    same.role = role;
    if (may) same.may = may;
    if (!target.dir) delete same.may;
    if (fid) same.fid = fid;
    else delete same.fid;
    if (target.dir) delete same.file;
    else same.file = true;
    same.lastSeen = Date.now();
    writeAll(store);
    return same;
  }
  const share: ShareRecord = {
    id: `s${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`,
    drive,
    rel,
    email,
    role,
    ...(may?.length ? { may } : {}),
    created: Date.now(),
    lastSeen: Date.now(),
    ...(fid ? { fid } : {}),
    ...(target.dir ? {} : { file: true as const }),
  };
  store.shares.push(share);
  writeAll(store);
  return share;
}

/** Changes what a share's guest may do: its role ("view" looks, "upload" also adds files) and what else (`may`), each
 *  left as it is when not given. The share it changed, or null when there's no share with that id; an error for a role
 *  or a power that isn't one. */
export function setShareAccess(id: string, change: { role?: unknown; may?: unknown }): ShareRecord | null {
  const { role } = change;
  if (role !== undefined && role !== "view" && role !== "upload")
    throw Object.assign(new Error('A share lets its guest look ("view") or add files ("upload").'), { status: 400 });
  const may = powersAsked(change.may);
  if (role === undefined && may === undefined) throw Object.assign(new Error("Say what they may do."), { status: 400 });
  const store = readAll();
  const share = store.shares.find((x) => x.id === id);
  if (!share) return null;
  // (A share of a file is a look at that file, as createShare keeps it.)
  if ((role === "upload" || may?.length) && !shareTarget(share).dir) throw FILE_ONLY();
  if (role) share.role = role;
  if (may) {
    if (may.length) share.may = may;
    else delete share.may;
  }
  writeAll(store);
  return share;
}
/** The same for its role alone. */
export const setShareRole = (id: string, role: unknown): ShareRecord | null =>
  setShareAccess(id, { role: role ?? null });

/** Takes a share away: its guest fails on their next request and its unused links are void. An address nothing is
 *  shared with any more is signed out everywhere, so sharing with it again later starts with a new invite. */
export function removeShare(id: string): boolean {
  const store = readAll();
  const gone = store.shares.find((x) => x.id === id);
  if (!gone) return false;
  store.shares = store.shares.filter((x) => x.id !== id);
  writeAll(store);
  dropInvites(id);
  dropLinks({ share: id }); // (Its links for apps open nothing any more: they go.)
  if (!store.shares.some((x) => x.email === gone.email)) {
    dropSessions(gone.email);
    dropLinks({ email: gone.email });
  }
  return true;
}
/** Takes everything away: every share, override, unused link and session (Settings → Sharing → Stop sharing). */
export function removeAllShares(): void {
  writeAll({ shares: [], overrides: [] });
  dropInvites();
  dropSessions();
  dropLinks("all");
}

/** The owner renamed or moved something in Drive: its shares and overrides, and those under it, go along. */
export function followMove(drive: string, from: string, to: string): void {
  const a = fold(segments(from).join("/")),
    b = segments(to).join("/");
  if (!a || !b) return;
  // (The file has been moved by now: what can't be noted here doesn't undo that. A closed folder stays closed by its number.)
  let store: Store;
  try {
    store = readAll();
  } catch (e) {
    console.error("[share]", (e as Error).message);
    return;
  }
  let changed = false;
  const were = store.shares.map(({ id, drive, rel }) => ({ id, drive, rel }));
  for (const x of [...store.shares, ...store.overrides]) {
    if (x.drive !== drive) continue;
    const rel = segments(x.rel).join("/"),
      f = fold(rel);
    if (f !== a && !f.startsWith(`${a}/`)) continue;
    x.rel = b + rel.slice(a.length);
    changed = true;
  }
  if (changed)
    try {
      writeAll(store);
    } catch (e) {
      console.error("[share]", (e as Error).message);
    }
  // (Links for apps go along too.)
  try {
    followLinks(drive, from, to, fold, (s) => segments(s), were);
  } catch (e) {
    console.error("[share]", (e as Error).message);
  }
}

let lastSeenWrite = 0;
/** When a guest last came (kept at most once a minute, like the paired phones in server/remote.ts). */
export function touchShare(id: string) {
  if (Date.now() - lastSeenWrite < 60_000) return;
  lastSeenWrite = Date.now();
  const store = readAll();
  const share = store.shares.find((x) => x.id === id);
  if (share) {
    share.lastSeen = Date.now();
    writeAll(store);
  }
}

// Overrides: what one address gets at one path, apart from the shares (the same file's `overrides` list). An
// override's path is where it takes hold: it replaces the shares' union for that path and everything under it —
// "view" or "upload" say what the guest may do there, "none" says they may not. It never grants access on its own:
// a path is served only where a share covers it too (server/share/guest.ts).

// An override belongs to the folder it was set on, not to its name: it's kept with that folder's number on the disk
// (`fid`), and holds wherever the folder is found, so renaming or moving it in Explorer doesn't open it up. Its path
// holds too: a new folder under the old name is as closed as the old one was.

/** What a file or folder is, whatever it's called. `fid`: its number on its disk. `born`: for a file, when it was made, to the
 *  fraction of a second, which most programs keep when they save by putting a new file in the old one's place. Each ""
 *  when it can't be told. */
interface Id {
  fid: string;
  born: string;
}
function idOf(full: string): Id {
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
function isOn(o: OverrideRecord, full: string, { fid, born }: Id): boolean {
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
function isSole(full: string, born: string): boolean {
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
const isItself = (o: OverrideRecord, full: string, id: Id): boolean =>
  isOn(o, full, id) && (o.fid === id.fid || !fs.existsSync(placeOf(o)));
/** Where an override's file is a new one (a program saved it anew), it's the new one's as well. A folder isn't followed
 *  that way: another folder under the old name is another folder. */
function followSaved(o: OverrideRecord): boolean {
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
/** Gives overrides and shares of folders made before they had a number theirs, while their path still leads there.
 *  With `follow`, files programs saved anew are followed as well (a look at every one: not for each guest request). */
function numbered(store: Store, follow = false): Store {
  let changed = false;
  for (const o of store.overrides) {
    if ((follow || !o.fid) && followSaved(o)) changed = true;
    if (o.fid) continue;
    let fid = "";
    try {
      fid = fidOf(resolve(driveRoot(o.drive), o.rel));
    } catch {
      /* the drive or the path is gone */
    }
    if (fid) {
      o.fid = fid;
      changed = true;
    }
  }
  for (const s of store.shares) {
    if (s.fid || s.file) continue;
    try {
      const t = targetOf(s.drive, s.rel),
        fid = t.dir ? fidOf(t.full) : "";
      if (fid) {
        s.fid = fid;
        changed = true;
      } else if (!t.dir) {
        s.file = true;
        changed = true;
      }
    } catch {
      /* the same */
    }
  }
  if (changed) writeAll(store);
  return store;
}

/** Every override, as the shares' own list answers them, files saved anew followed (the share server asks every few
 *  seconds, server.ts). */
export const listOverrides = (): OverrideRecord[] => numbered(readAll(), true).overrides;

/** The overrides one address has (read fresh, like the shares: an override taken away is gone on the next request). */
export const overridesOf = (email: unknown): OverrideRecord[] => {
  const e = cleanEmail(email);
  return numbered(readAll()).overrides.filter((x) => x.email === e);
};

/** Where an override's path is on this computer, whichever drive it was set through ("" when that drive is gone). */
const places = new WeakMap<OverrideRecord, string>();
function placeOf(o: OverrideRecord): string {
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

const closedAt = (o: OverrideRecord, email: string) =>
  Object.assign(
    new Error(
      `"${segments(o.rel).pop() || "The drive"}" is closed to ${email}, and so is everything in it. Open that one to them first.`,
    ),
    { status: 409 },
  );
/** The closed folder above a path (not the path's own), for one address; null when there's none. */
export function closedAbove(ovs: OverrideRecord[], drive: string, root: string, at: string): OverrideRecord | null {
  const parts = at.split("/").filter(Boolean);
  if (!parts.length) return null;
  const o = overrideAt(ovs, drive, root, parts.slice(0, -1).join("/"));
  return o?.role === "none" ? o : null;
}

/** Sets (or changes) what one address gets at one path: "view" or "upload" replace the shares' union there, "none"
 *  removes access. One override per folder and address, whichever drive it's reached through — the same one again only
 *  changes its role. */
export function setOverride(input: {
  drive: string;
  rel: string;
  email: unknown;
  role: unknown;
  may?: unknown;
}): OverrideRecord {
  const email = cleanEmail(input.email);
  if (!EMAIL_RE.test(email)) throw Object.assign(new Error("That email isn't a valid address."), { status: 400 });
  if (input.role !== "view" && input.role !== "upload" && input.role !== "none")
    throw Object.assign(new Error('An override says "view", "upload" or "none".'), { status: 400 });
  const asked = input.role === "none" ? [] : powersAsked(input.may);
  const drive = String(input.drive || "");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(drive)) throw Object.assign(new Error("Which drive?"), { status: 400 });
  let rel: string;
  try {
    rel = segments(input.rel).join("/");
  } catch (e) {
    throw Object.assign(new Error((e as Error).message), { status: 400 });
  }
  let full = "",
    id: Id = { fid: "", born: "" };
  try {
    full = resolve(driveRoot(drive), rel);
    id = idOf(full);
  } catch {
    /* not there: kept by its path */
  }
  // (A file is looked at, or not: nothing is added to it, renamed in it or moved out of it.)
  let isFile = false;
  try {
    isFile = !!full && fs.statSync(full).isFile();
  } catch {
    /* not there */
  }
  if (asked?.length && isFile) throw FILE_ONLY();
  const { fid, born } = id;
  if (input.role !== "none" && fid) {
    const root = driveRoot(drive),
      shut = closedAbove(overridesOf(email), drive, root, canonicalRel(root, rel));
    if (shut) throw closedAt(shut, email);
  }
  const store = readAll();
  const isIt = (x: OverrideRecord) =>
    x.email === email && ((x.drive === drive && x.rel === rel) || isItself(x, full, id));
  const same = store.overrides.find(isIt);
  if (same) {
    same.role = input.role as OverrideRecord["role"];
    same.drive = drive;
    same.rel = rel;
    const may = asked ?? (isFile ? [] : cleanPowers(same.may));
    if (may.length) same.may = may;
    else delete same.may;
    if (fid) same.fid = fid;
    if (born) {
      same.born = born;
      same.sole = isSole(full, born);
    } else {
      delete same.born;
      delete same.sole;
    }
    store.overrides = store.overrides.filter((x) => x === same || !isIt(x));
    writeAll(store);
    return same;
  }
  const o: OverrideRecord = {
    id: `o${Date.now().toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`,
    drive,
    rel,
    email,
    role: input.role as OverrideRecord["role"],
    ...(asked?.length ? { may: asked } : {}),
    ...(fid ? { fid } : {}),
    ...(born ? { born, sole: isSole(full, born) } : {}),
  };
  store.overrides.push(o);
  writeAll(store);
  return o;
}

/** Takes an override away: the path is back to what the shares alone give. False when there was none. */
export function removeOverride(drive: string, rel: string, email: unknown): boolean {
  const e = cleanEmail(email),
    d = String(drive || "");
  let r: string;
  try {
    r = segments(rel).join("/");
  } catch (e) {
    throw Object.assign(new Error((e as Error).message), { status: 400 });
  }
  let full = "",
    id: Id = { fid: "", born: "" };
  try {
    full = resolve(driveRoot(d), r);
    id = idOf(full);
  } catch {
    /* not there: by its path */
  }
  const store = readAll();
  const left = store.overrides.filter(
    (x) => !(x.email === e && ((x.drive === d && x.rel === r) || isItself(x, full, id))),
  );
  if (left.length === store.overrides.length) return false;
  store.overrides = left;
  writeAll(store);
  return true;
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
