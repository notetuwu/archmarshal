// What each guest has put in over the last day (limits.ts), and a new file opened for an upload under a free name.
import fsp from "node:fs/promises";
import path from "node:path";
import { uniqueName } from "../drive/safe";
import { LIMITS } from "./limits";

const no = (status: number, message: string) => Object.assign(new Error(message), { status });
const DAY = 86_400_000;
const sent = new Map<string, { at: number; bytes: number }[]>();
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
export const sentToday = (who: string) => {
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
export async function newFile(dir: string, name: string): Promise<{ target: string; fh: fsp.FileHandle }> {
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
