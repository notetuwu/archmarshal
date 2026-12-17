// Setting and taking away overrides: what one address gets at one path, apart from the shares.
import fs from "node:fs";
import { canonicalRel, resolve, segments } from "../../drive/safe";
import { cleanPowers } from "../../../shared/drive-share";
import { cleanEmail, EMAIL_RE, driveRoot, readAll, writeAll } from "./file";
import { idOf, isItself, isSole, type Id } from "./ids";
import { overridesOf } from "./read";
import { closedAbove } from "./override-at";
import { closedAt, FILE_ONLY, powersAsked } from "./checks";
import type { OverrideRecord } from "../../../shared/drive-share";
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
