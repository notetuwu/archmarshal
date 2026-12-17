// Making, changing and taking away shares, following the owner's moves in Drive, and when a guest last came.
import { isSystemDisk } from "../../drive/private";
import { canonicalRel, segments } from "../../drive/safe";
import { dropInvites, dropSessions } from "../tokens";
import { dropLinks, followLinks } from "../applinks";
import type { ShareRole } from "../../../shared/drive-share";
import { cleanEmail, EMAIL_RE, driveRoot, fold, readAll, writeAll, type Store } from "./file";
import { neverShared } from "./never";
import { shareTarget, targetOf } from "./target";
import { fidOf } from "./ids";
import { overridesOf } from "./read";
import { overrideAt } from "./override-at";
import { closedAt, FILE_ONLY, powersAsked } from "./checks";
import type { ShareRecord } from "../../../shared/drive-share";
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
/** When a guest last came (kept at most once a minute, like the paired phones in server/remote/). */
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
