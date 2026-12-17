// Where the height map's tiles come from and go: Mapterhorn's list of files (kept for when there's no internet), the
// file that holds a tile, and a tile kept in the map data folder.
import fs from "node:fs";
import path from "node:path";
import { HEADERS } from "./fetch";
import { RemoteArchive } from "./pmtiles";

// (A test points it at a server of its own.)
const LIST = process.env.MAPS_TERRAIN_LIST || "https://download.mapterhorn.com/download_urls.json";
interface Item {
  name: string;
  url: string;
  size: number;
  min_zoom: number;
  max_zoom: number;
  min_lon: number;
  min_lat: number;
  max_lon: number;
  max_lat: number;
}
interface List {
  version: string;
  items: Item[];
}

/** The highest zoom any of Mapterhorn's files reaches. */
export const MAX_ZOOM = 18;

let list: { at: number; data: List; byName: Map<string, Item>; planet: Item | null } | null = null;
const archives = new Map<string, RemoteArchive>();

const listFile = (folder: string) => path.join(folder, "terrain", "download_urls.json");

/** Mapterhorn's list of files: asked once a day, kept in the folder for when there's no internet. */
export async function files(folder: string) {
  if (list && Date.now() - list.at < 86_400_000) return list;
  let data: List | null = null,
    fresh = false;
  try {
    const r = await fetch(LIST, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
    const got = r.ok ? ((await r.json()) as List) : null;
    // (Only files of the web's: a list that named an address of this computer or this network isn't Mapterhorn's.)
    if (got && Array.isArray(got.items)) {
      data = {
        ...got,
        items: got.items.filter(
          (i) =>
            typeof i?.name === "string" &&
            (process.env.MAPS_TERRAIN_LIST || /^https:\/\/([\w-]+\.)*mapterhorn\.com\//.test(String(i.url))),
        ),
      };
      fs.mkdirSync(path.dirname(listFile(folder)), { recursive: true });
      fs.writeFileSync(listFile(folder), JSON.stringify(data));
      fresh = true;
    }
  } catch {
    /* offline: the kept list */
  }
  if (!data) {
    try {
      data = JSON.parse(fs.readFileSync(listFile(folder), "utf8"));
    } catch {
      /* none kept */
    }
  }
  if (!data) throw new Error("Mapterhorn can't be reached, and its list of files isn't kept here yet.");
  const byName = new Map(data.items.map((i) => [i.name.replace(/\.pmtiles$/, ""), i]));
  // (Try again in a minute when only the kept list could be read.)
  list = { at: fresh ? Date.now() : Date.now() - 86_340_000, data, byName, planet: byName.get("planet") || null };
  return list;
}

/** The file of Mapterhorn's that holds tile z/x/y: the planet's up to its zoom, else the region's it lies in. */
export function fileFor(l: NonNullable<typeof list>, z: number, x: number, y: number): Item | null {
  if (l.planet && z >= l.planet.min_zoom && z <= l.planet.max_zoom) return l.planet;
  for (let zr = 0; zr <= z; zr++) {
    const it = l.byName.get(`${zr}-${x >> (z - zr)}-${y >> (z - zr)}`);
    if (it && z >= it.min_zoom && z <= it.max_zoom) return it;
  }
  return null;
}
export const archive = (url: string) => {
  let a = archives.get(url);
  if (!a) {
    a = new RemoteArchive(url);
    archives.set(url, a);
  }
  return a;
};

export const tilePath = (folder: string, z: number, x: number, y: number) =>
  path.join(folder, "terrain", "tiles", String(z), String(x), `${y}.webp`);
export const nonePath = (p: string) => p.replace(/\.webp$/, ".none");

/** What was kept since the server started (added to the count kept in maps.json by index.ts). */
export const keptLately = { tiles: 0, bytes: 0 };

export function keep(file: string, bytes: Uint8Array | null) {
  if (bytes) {
    keptLately.tiles++;
    keptLately.bytes += bytes.length;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const to = bytes ? file : nonePath(file),
    tmp = `${to}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, bytes || new Uint8Array(0));
  fs.renameSync(tmp, to);
}
