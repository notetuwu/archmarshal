// The PMTiles format (version 3): its header, its directories (unpacked and read), a tile's number and the entry
// that holds it. Nothing here reads from the web (pmtiles.ts does).
import zlib from "node:zlib";
export interface Header {
  rootOffset: number;
  rootLength: number;
  metaOffset: number;
  metaLength: number;
  leafOffset: number;
  leafLength: number;
  dataOffset: number;
  dataLength: number;
  internal: number;
  minZoom: number;
  maxZoom: number;
}
export interface Entry {
  id: number;
  offset: number;
  length: number;
  run: number;
}

const u64 = (v: DataView, at: number) => Number(v.getBigUint64(at, true));

export function readHeader(b: Uint8Array): Header {
  if (b.length < 127 || new TextDecoder().decode(b.subarray(0, 7)) !== "PMTiles" || b[7] !== 3)
    throw new Error("That isn't a PMTiles file of version 3.");
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return {
    rootOffset: u64(v, 8),
    rootLength: u64(v, 16),
    metaOffset: u64(v, 24),
    metaLength: u64(v, 32),
    leafOffset: u64(v, 40),
    leafLength: u64(v, 48),
    dataOffset: u64(v, 56),
    dataLength: u64(v, 64),
    internal: b[97],
    minZoom: b[100],
    maxZoom: b[101],
  };
}

/** A directory unpacked is a few MB at most. */
const UNPACKED = 64 << 20;
function unpack(b: Uint8Array, how: number): Uint8Array {
  if (how === 0 || how === 1) return b;
  if (how === 2) return zlib.gunzipSync(b, { maxOutputLength: UNPACKED });
  if (how === 3) return zlib.brotliDecompressSync(b, { maxOutputLength: UNPACKED });
  throw new Error("This PMTiles file's directories are compressed in a way that can't be read here (zstd).");
}

/** A directory: varints, column by column (ids as differences, run lengths, lengths, offsets with 0 for "right after
 *  the one before"). */
export function readDirectory(raw: Uint8Array, how: number): Entry[] {
  const b = unpack(raw, how);
  let at = 0;
  // (Numbers past 2^53 don't occur: tile ids to zoom 26 and offsets of files under 9 PB.)
  const varint = () => {
    let n = 0,
      mul = 1,
      byte: number;
    do {
      if (at >= b.length) throw new Error("This PMTiles file is damaged.");
      byte = b[at++];
      n += (byte & 0x7f) * mul;
      mul *= 128;
    } while (byte & 0x80);
    return n;
  };
  const count = varint();
  if (count > b.length / 4) throw new Error("This PMTiles file is damaged."); // (Four numbers each: more can't be in it.)
  const out: Entry[] = Array.from({ length: count }, () => ({ id: 0, offset: 0, length: 0, run: 0 }));
  let last = 0;
  for (const e of out) {
    last += varint();
    e.id = last;
  }
  for (const e of out) e.run = varint();
  for (const e of out) e.length = varint();
  out.forEach((e, i) => {
    const v = varint();
    e.offset = v === 0 && i > 0 ? out[i - 1].offset + out[i - 1].length : v - 1;
  });
  return out;
}

/** A tile's number: every tile of the zoom levels before it, then its place along the Hilbert curve of its level. */
export function tileId(z: number, x: number, y: number): number {
  // (As PMTiles' own code does it: the low bits are all that count, so the coordinates may run negative.)
  const xy = [x, y];
  let d = 0;
  for (let s = 2 ** z / 2; s >= 1; s /= 2) {
    const rx = (xy[0] & s) > 0 ? 1 : 0,
      ry = (xy[1] & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        xy[0] = s - 1 - xy[0];
        xy[1] = s - 1 - xy[1];
      }
      [xy[0], xy[1]] = [xy[1], xy[0]];
    }
  }
  return (4 ** z - 1) / 3 + d;
}

/** The entry that holds tile `id`, or the leaf directory to look in (`run` 0), or null: the file has no such tile. */
export function findEntry(entries: Entry[], id: number): Entry | null {
  let lo = 0,
    hi = entries.length - 1;
  while (lo <= hi) {
    const k = (lo + hi) >> 1,
      c = id - entries[k].id;
    if (c > 0) lo = k + 1;
    else if (c < 0) hi = k - 1;
    else return entries[k];
  }
  if (hi >= 0) {
    const e = entries[hi];
    if (e.run === 0 || id - e.id < e.run) return e;
  }
  return null;
}
