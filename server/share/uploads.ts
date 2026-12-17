// Guests' uploads, written by Archmarshal's own process: the one that answers the internet (front.ts) can write nothing
// anywhere, it hands over what arrives piece by piece (desk.ts). Everything that limits an upload is kept here.
import crypto from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { PathError, segments, uniqueName } from "../drive/safe";
import { LIMITS } from "./limits";
import { refusedName } from "./upload-names";

/** A file at most: 2 GB (an upload is refused before or as it goes past this). */
export const MAX_UPLOAD = 2 * 1024 * 1024 * 1024;
const no = (status: number, message: string) => Object.assign(new Error(message), { status });
const HALF = "The upload stopped half-way.";

// Uploads: how many a guest has under way, and what they've put in over the last day (limits.ts).
const DAY = 86_400_000;
const busy = new Map<string, number>();
const sent = new Map<string, { at: number; bytes: number }[]>();
/** Bytes announced by uploads under way and not written yet, everyone's: room on the disk that is spoken for. */
let coming = 0;
/** What each guest has uploaded over the last day (Settings → Sharing shows it). */
export function uploadUsage(): Record<string, { files: number; bytes: number }> {
  const out: Record<string, { files: number; bytes: number }> = {};
  for (const who of [...sent.keys()]) {
    const list = sentToday(who);
    if (list.length) out[who] = { files: list.length, bytes: list.reduce((n, x) => n + x.bytes, 0) };
  }
  return out;
}
/** The owner lets a guest upload a full day's worth again (Settings → Sharing). */
export function resetUploads(who: string): void {
  sent.delete(who);
}
const sentToday = (who: string) => {
  const now = Date.now(),
    list = (sent.get(who) || []).filter((x) => now - x.at < DAY);
  sent.set(who, list);
  return list;
};

/** A folder a guest makes counts as one of their files for the day. */
export function countFolder(who: string): void {
  const today = sentToday(who);
  if (today.length >= LIMITS.uploadFilesPerDay)
    throw no(429, "That's as much as can be added today. Try again tomorrow.");
  today.push({ at: Date.now(), bytes: 0 });
}

/** A new file in `dir` under `name` or the first free name like it, opened for writing: never a file that was there,
 *  even when two ask for the same name at once. */
async function newFile(dir: string, name: string): Promise<{ target: string; fh: fsp.FileHandle }> {
  for (let i = 0; i < 100; i++) {
    const target = path.join(dir, uniqueName(dir, name));
    try {
      return { target, fh: await fsp.open(target, "wx") };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw no(403, "That file can't be saved here.");
    }
  }
  throw no(409, "That name is taken.");
}

/** One upload under way. `still`: whether its guest may (still) add files there, asked again every few seconds. */
interface Upload {
  who: string;
  target: string;
  fh: fsp.FileHandle;
  declared: number;
  size: number;
  still: () => boolean;
  looked: number;
  idle?: NodeJS.Timeout;
  from: unknown;
  line: Promise<unknown>;
  over: boolean;
}
const open = new Map<string, Upload>();

const freed = (who: string) => {
  const left = (busy.get(who) || 1) - 1;
  if (left > 0) busy.set(who, left);
  else busy.delete(who);
};
/** (The front ends an upload that sends nothing, sooner: this is for one it forgot.) */
const wake = (id: string, u: Upload) => {
  clearTimeout(u.idle);
  u.idle = setTimeout(() => void dropUpload(id), LIMITS.uploadIdleMs * 2);
  u.idle.unref();
};

/** Begins an upload by guest `who` into `dir`; answers with what the rest of it goes by. Refused before a byte is
 *  written: without a Content-Length (411), past MAX_UPLOAD (413), with LIMITS.uploadsAtOnce of theirs under way already,
 *  past their files or bytes for the day (429), when it would leave less than limits.ts's room free on that disk (507), or
 *  under a name upload-names.ts refuses. Written to a new name only, and taken away again when it doesn't arrive whole.
 *  `from`: who hands it over; when that ends, so does the upload (dropUploads). */
export async function beginUpload(
  dir: string,
  name: string,
  length: string | undefined,
  who: string,
  still: () => boolean,
  from: unknown,
  opts: { into?: string; max?: number } = {},
): Promise<string> {
  const declared = Number(length);
  if (!length || !Number.isSafeInteger(declared) || declared < 0)
    throw no(411, "Say how large the file is (Content-Length).");
  if (declared > MAX_UPLOAD) throw no(413, "That file is too large (2 GB at most).");
  if (opts.max !== undefined && declared > opts.max)
    throw no(413, `That file is too large (${Math.round(opts.max / 1048576)} MB at most).`);
  const parts = segments(String(name || "").trim() || "upload");
  if (parts.length !== 1) throw new PathError("That isn't a plain file name.");
  const clean = parts[0],
    why = refusedName(clean);
  if (why) throw no(403, why);
  if ((busy.get(who) || 0) >= LIMITS.uploadsAtOnce) throw no(429, "Wait for your other uploads to finish.");
  const today = sentToday(who);
  if (
    today.length >= LIMITS.uploadFilesPerDay ||
    today.reduce((n, x) => n + x.bytes, 0) + declared > LIMITS.uploadBytesPerDay
  )
    throw no(429, "That's as much as can be uploaded today. Try again tomorrow.");
  let free = Infinity;
  try {
    const fsd = fs.statfsSync(dir);
    free = fsd.bavail * fsd.bsize;
  } catch {
    /* a disk that can't say: no check */
  }
  if (free - coming - declared < LIMITS.diskKeepFree) throw no(507, "There isn't enough room left for that.");
  busy.set(who, (busy.get(who) || 0) + 1);
  today.push({ at: Date.now(), bytes: declared });
  coming += declared;
  let made: { target: string; fh: fsp.FileHandle };
  // (`into`: a new file of the caller's at that exact place, a new version being written before it takes the old one's
  // place, desk.ts. Never over anything there either.)
  try {
    made = opts.into
      ? {
          target: opts.into,
          fh: await fsp.open(opts.into, "wx").catch(() => {
            throw no(409, "That file is being saved already.");
          }),
        }
      : await newFile(dir, clean);
  } catch (e) {
    coming -= declared;
    freed(who);
    throw e;
  }
  const id = crypto.randomUUID();
  const u: Upload = {
    who,
    ...made,
    declared,
    size: 0,
    still,
    looked: Date.now(),
    from,
    line: Promise.resolve(),
    over: false,
  };
  open.set(id, u);
  wake(id, u);
  return id;
}

/** The next piece of an upload. */
export function addToUpload(id: string, piece: Uint8Array): Promise<void> {
  const u = open.get(id);
  if (!u) return Promise.reject(no(400, HALF));
  const run = u.line.then(async () => {
    if (u.over) throw no(400, HALF);
    wake(id, u);
    if (u.size + piece.length > u.declared) throw no(413, "More came than was announced.");
    // (Their access may have been taken away since it began.)
    if (Date.now() - u.looked > 5000) {
      u.looked = Date.now();
      if (!u.still()) throw no(403, "You can only look here, not upload.");
    }
    u.size += piece.length;
    coming -= piece.length;
    try {
      await u.fh.appendFile(piece);
    } catch (e) {
      throw no((e as NodeJS.ErrnoException).code === "ENOSPC" ? 507 : 400, HALF);
    }
  });
  u.line = run.catch(() => {});
  return run;
}

async function close(id: string, u: Upload, whole: boolean) {
  open.delete(id);
  await u.line;
  if (u.over) return;
  u.over = true;
  clearTimeout(u.idle);
  await u.fh.close().catch(() => {});
  coming -= u.declared - u.size;
  if (!whole) await fsp.rm(u.target, { force: true }).catch(() => {});
  freed(u.who);
}

/** It has all arrived: the name it was kept under. On Windows it's marked as come from the internet, as a browser's
 *  download is, so Windows and Office are as careful with it. */
export async function endUpload(id: string): Promise<{ name: string; size: number }> {
  const u = open.get(id);
  if (!u) throw no(400, HALF);
  await u.line;
  const whole = u.size === u.declared && u.still();
  await close(id, u, whole);
  if (!whole) throw no(400, HALF);
  if (process.platform === "win32")
    await fsp.writeFile(`${u.target}:Zone.Identifier`, "[ZoneTransfer]\r\nZoneId=3\r\n").catch(() => {
      /* a disk without such marks */
    });
  return { name: path.basename(u.target), size: u.size };
}
/** It stopped half-way: what there is of it goes. */
export async function dropUpload(id: string): Promise<void> {
  const u = open.get(id);
  if (u) await close(id, u, false);
}
/** The same for every upload someone handed over (the front's process ended, sharing is stopped). */
export async function dropUploads(from: unknown): Promise<void> {
  await Promise.all([...open].filter(([, u]) => u.from === from).map(([id]) => dropUpload(id)));
}
