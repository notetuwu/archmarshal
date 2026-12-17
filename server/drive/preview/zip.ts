// A small zip reader for office files and zips (node:zlib, no package): the central directory, then one entry at a time.
import fsp from "node:fs/promises";
import { promisify } from "node:util";
import zlib from "node:zlib";
const inflateRaw = promisify(zlib.inflateRaw);
export const PART_MAX = 8 * 1024 * 1024;
/** How much of an unpacked part the patterns below look at: a preview needs the beginning, and the lazy patterns must
 *  never get a crafted file large enough to keep the server busy (a guest may upload one, then preview it). */
export const XML_MAX = 512 * 1024;
/** Entries of a zip's directory read at most. */
export const ENTRIES_MAX = 5000;

// ---- A small zip reader: the central directory, then one entry at a time. ----
export interface ZipEntry {
  name: string;
  method: number;
  csize: number;
  usize: number;
  offset: number;
}

export async function zipEntries(
  fh: fsp.FileHandle,
  size: number,
): Promise<{ entries: ZipEntry[]; total: number } | null> {
  const tail = Math.min(size, 65_557);
  const buf = Buffer.alloc(tail);
  await fh.read(buf, 0, tail, size - tail);
  let eocd = -1;
  for (let i = tail - 22; i >= 0; i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) return null;
  const total = buf.readUInt16LE(eocd + 10),
    cdSize = buf.readUInt32LE(eocd + 12),
    cdOff = buf.readUInt32LE(eocd + 16);
  if (cdOff + cdSize > size) return null;
  const cd = Buffer.alloc(Math.min(cdSize, 4 * 1024 * 1024));
  await fh.read(cd, 0, cd.length, cdOff);
  const entries: ZipEntry[] = [];
  for (let p = 0; p + 46 <= cd.length && entries.length < ENTRIES_MAX && cd.readUInt32LE(p) === 0x02014b50;) {
    const n = cd.readUInt16LE(p + 28),
      x = cd.readUInt16LE(p + 30),
      c = cd.readUInt16LE(p + 32);
    if (p + 46 + n > cd.length) break;
    entries.push({
      method: cd.readUInt16LE(p + 10),
      csize: cd.readUInt32LE(p + 20),
      usize: cd.readUInt32LE(p + 24),
      offset: cd.readUInt32LE(p + 42),
      name: cd.toString("utf8", p + 46, p + 46 + n),
    });
    p += 46 + n + x + c;
  }
  return { entries, total };
}

export async function zipRead(fh: fsp.FileHandle, e: ZipEntry): Promise<string | null> {
  if (e.usize > PART_MAX || e.csize > PART_MAX || (e.method !== 0 && e.method !== 8)) return null;
  const lh = Buffer.alloc(30);
  await fh.read(lh, 0, 30, e.offset);
  if (lh.readUInt32LE(0) !== 0x04034b50) return null;
  const data = Buffer.alloc(e.csize);
  await fh.read(data, 0, e.csize, e.offset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28));
  try {
    // (Unpacked on libuv's threads: a big part doesn't hold up the server meanwhile.)
    return (e.method === 8 ? await inflateRaw(data, { maxOutputLength: PART_MAX }) : data)
      .toString("utf8")
      .slice(0, XML_MAX);
  } catch {
    return null;
  }
}
