// The height map, from Mapterhorn (https://mapterhorn.com): 9.9 TB in full, so it isn't downloaded whole. A tile the map
// asks for (GET /api/maps/terrain/z/x/y.webp) is answered from the map data folder when it's there, and otherwise read
// out of Mapterhorn's files by range (pmtiles.ts), kept, and answered. Kept tiles stay: what was looked at once works
// without the internet. An area can be saved ahead of time (`saveArea`): its tiles to a zoom, got in long ranges.
//
// The tiles are Mapterhorn's own bytes (Terrarium-encoded WebP, 512 pixels), as tiles.mapterhorn.com serves them, so a
// map switches from that address to this one without any other change. Where Mapterhorn has no tile (past zoom 12
// outside the surveyed countries), the answer is 404, as there.
//
// On disk: terrain/tiles/z/x/y.webp, and an empty y.none where Mapterhorn has none. Mapterhorn's list of files
// (download_urls.json: the planet to zoom 12, and a file per surveyed region from zoom 13) is kept beside them, so the
// kept tiles are found by the same rules without the internet.
import fs from "node:fs";
import { roomFor } from "./fetch";
import { readRange } from "./pmtiles";
import { archive, fileFor, files, keep, nonePath, tilePath } from "./terrain-source";
export { roomFor };
export { MAX_ZOOM, tilePath, keptLately } from "./terrain-source";
export { tileRange, countTiles, AREA_LIMIT, saveArea, type AreaProgress } from "./terrain-areas";

const asked = new Map<string, Promise<Uint8Array | null>>();
/** Tile z/x/y's bytes (null: Mapterhorn has none there). From the folder when kept; else got and kept. */
export function terrainTile(folder: string, z: number, x: number, y: number): Promise<Uint8Array | null> {
  const file = tilePath(folder, z, x, y);
  if (fs.existsSync(file)) return fs.promises.readFile(file);
  if (fs.existsSync(nonePath(file))) return Promise.resolve(null);
  let p = asked.get(file);
  if (!p) {
    p = (async () => {
      const l = await files(folder);
      const it = fileFor(l, z, x, y);
      if (!it) return null;
      const at = await archive(it.url).locate(z, x, y);
      const bytes = at ? await readRange(it.url, at.offset, at.offset + at.length, AbortSignal.timeout(60_000)) : null;
      // (The map gets its tile also when the drive is full or gone: it just isn't kept.)
      try {
        roomFor(folder, bytes?.length || 0);
        keep(file, bytes);
      } catch (e) {
        console.error("[maps]", (e as Error).message);
      }
      return bytes;
    })().finally(() => asked.delete(file));
    asked.set(file, p);
  }
  return p;
}
