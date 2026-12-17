// Reading a .vsix (a zip) by its central directory: the list of what's in it, and one entry unpacked.
import zlib from "node:zlib";
import { Bad, mb } from "./common";

export interface ZipEntry {
  name: string;
  method: number;
  size: number;
  packed: number;
  at: number;
  flags: number;
}
export function zipEntries(buf: Buffer): Map<string, ZipEntry> {
  // The end record is in the last 64 KB (after it only a comment).
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
  if (end < 0) throw new Bad(502, "The download from Open VSX isn't a whole extension file (no zip directory in it).");
  const count = buf.readUInt16LE(end + 10),
    size = buf.readUInt32LE(end + 12),
    start = buf.readUInt32LE(end + 16);
  if (count === 0xffff || start === 0xffffffff) throw new Bad(413, "The extension file is too big to read here.");
  if (start + size > buf.length) throw new Bad(502, "The download from Open VSX is cut short.");
  const out = new Map<string, ZipEntry>();
  let p = start;
  for (let n = 0; n < count && n < 50_000; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50)
      throw new Bad(502, "The extension file's directory can't be read.");
    const flags = buf.readUInt16LE(p + 8),
      method = buf.readUInt16LE(p + 10),
      packed = buf.readUInt32LE(p + 20),
      unpacked = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28),
      extraLen = buf.readUInt16LE(p + 30),
      commentLen = buf.readUInt16LE(p + 32),
      at = buf.readUInt32LE(p + 42);
    const name = buf.toString(flags & 0x800 ? "utf8" : "latin1", p + 46, p + 46 + nameLen);
    out.set(name, { name, method, size: unpacked, packed, at, flags });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}
export function unzip(buf: Buffer, e: ZipEntry, max: number): Buffer {
  if (e.flags & 1) throw new Bad(400, `${e.name} is locked with a password.`);
  if (e.size > max) throw new Bad(413, `${e.name} is ${mb(e.size)}: too big for a snippet file.`);
  if (e.at + 30 > buf.length || buf.readUInt32LE(e.at) !== 0x04034b50)
    throw new Bad(502, `${e.name} can't be found in the extension file.`);
  const from = e.at + 30 + buf.readUInt16LE(e.at + 26) + buf.readUInt16LE(e.at + 28);
  const data = buf.subarray(from, from + e.packed);
  if (data.length < e.packed) throw new Bad(502, `${e.name} is cut short.`);
  if (e.method === 0) return Buffer.from(data);
  if (e.method !== 8) throw new Bad(400, `${e.name} is packed in a way that isn't read here.`);
  try {
    return zlib.inflateRawSync(data, { maxOutputLength: max });
  } catch {
    throw new Bad(400, `${e.name} can't be unpacked.`);
  }
}
