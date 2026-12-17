// Areas of the height map saved for offline: their tiles to a zoom, got from Mapterhorn's files in long ranges.
import fs from "node:fs";
import { pace, roomFor, speedometer } from "./fetch";
import { readRange } from "./pmtiles";
import { archive, fileFor, files, keep, nonePath, tilePath } from "./terrain-source";
// ---- Areas saved for offline ------------------------------------------------------------------------------------------

/** The tiles of zoom z over the bounds [west, south, east, north]. */
export function tileRange(b: [number, number, number, number], z: number) {
  const n = 2 ** z,
    clampLat = (v: number) => Math.max(-85.0511, Math.min(85.0511, v));
  const tx = (lon: number) => Math.min(n - 1, Math.max(0, Math.floor(((lon + 180) / 360) * n)));
  const ty = (lat: number) => {
    const r = (clampLat(lat) * Math.PI) / 180;
    return Math.min(n - 1, Math.max(0, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n)));
  };
  return { x0: tx(b[0]), x1: tx(b[2]), y0: ty(b[3]), y1: ty(b[1]) };
}

/** How many tiles an area has up to a zoom (before asking which of them Mapterhorn has). */
export function countTiles(b: [number, number, number, number], maxZoom: number): number {
  let n = 0;
  for (let z = 0; z <= maxZoom; z++) {
    const r = tileRange(b, z);
    n += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  }
  return n;
}
/** At most this many tiles in one area (a large country to zoom 16 is about this). */
export const AREA_LIMIT = 5_000_000;

export interface AreaProgress {
  phase: "looking" | "downloading";
  done: number;
  total: number;
  rate: number;
  tiles: number;
  bytes: number;
  left: number;
}

/** Gets the tiles of an area that aren't kept yet. Each file's tiles are got in long ranges (tiles next to each other
 *  on the map are next to each other in the file), at the speed limit. Resolves with how many tiles and bytes the area
 *  has in all. */
export async function saveArea(
  folder: string,
  b: [number, number, number, number],
  maxZoom: number,
  opts: { signal: AbortSignal; limit: () => number; tell: (p: AreaProgress) => void },
) {
  const l = await files(folder);
  // Looking: which tiles are wanted and where each one is.
  const want = new Map<string, { file: string; at: { offset: number; length: number } }[]>();
  let tiles = 0,
    bytes = 0,
    missing = 0,
    looked = 0;
  const all = countTiles(b, maxZoom);
  const nothing: string[] = [];
  for (let z = 0; z <= maxZoom; z++) {
    const r = tileRange(b, z);
    const jobs: Promise<void>[] = [];
    for (let x = r.x0; x <= r.x1; x++)
      for (let y = r.y0; y <= r.y1; y++) {
        const file = tilePath(folder, z, x, y);
        if (++looked % 2000 === 0) await new Promise((ok) => setImmediate(ok));
        if (fs.existsSync(file)) {
          tiles++;
          bytes += fs.statSync(file).size;
          continue;
        }
        if (fs.existsSync(nonePath(file))) continue;
        const it = fileFor(l, z, x, y);
        if (!it) continue; // (The list itself says so: nothing to note for each tile.)
        jobs.push(
          archive(it.url)
            .locate(z, x, y)
            .then((at) => {
              if (!at) {
                nothing.push(file);
                return;
              }
              const list = want.get(it.url) || [];
              list.push({ file, at });
              want.set(it.url, list);
              missing++;
              tiles++;
              bytes += at.length;
            }),
        );
        if (jobs.length >= 64) {
          await Promise.all(jobs.splice(0));
          opts.tell({ phase: "looking", done: looked, total: all, rate: 0, tiles, bytes, left: missing });
        }
        if (opts.signal.aborted) throw new Error("Cancelled");
      }
    await Promise.all(jobs);
  }
  for (const [i, f] of nothing.entries()) {
    if (i % 50 === 49) await new Promise((ok) => setImmediate(ok));
    if (opts.signal.aborted) throw new Error("Cancelled");
    keep(f, null);
  }
  // Getting: per file, the tiles in the file's order, joined into ranges of up to 32 MB where the gaps are small.
  const total = [...want.values()].flat().reduce((n, t) => n + t.at.length, 0);
  roomFor(folder, total);
  let done = 0,
    left = missing;
  const speed = speedometer();
  for (const [url, list] of want) {
    list.sort((a, c) => a.at.offset - c.at.offset);
    for (let i = 0; i < list.length;) {
      let j = i + 1;
      while (
        j < list.length &&
        list[j].at.offset - (list[j - 1].at.offset + list[j - 1].at.length) < 262_144 &&
        list[j].at.offset + list[j].at.length - list[i].at.offset < 33_554_432
      )
        j++;
      const from = list[i].at.offset,
        to = list[j - 1].at.offset + list[j - 1].at.length;
      roomFor(folder, to - from);
      const got = await readRange(url, from, to, opts.signal);
      for (const t of list.slice(i, j))
        keep(t.file, got.subarray(t.at.offset - from, t.at.offset - from + t.at.length));
      done += list.slice(i, j).reduce((n, t) => n + t.at.length, 0);
      left -= j - i;
      speed.add(to - from);
      await pace(to - from, opts.limit());
      opts.tell({ phase: "downloading", done, total, rate: speed.rate(), tiles, bytes, left });
      if (opts.signal.aborted) throw new Error("Cancelled");
      i = j;
    }
  }
  return { tiles, bytes };
}
