// The colours folders wear — their icon in Drive (src/drive/Files.tsx) — kept in data/drive-folder-colours.json as
// { "<drive>|<rel>": "#rrggbb" }. One colour per drive and path inside it; a folder with no entry wears its own
// colour. The path is checked by the caller (server/drive/routes.ts, through safe.ts) and the colour is a hex string,
// so nothing here can name a path outside its drive or keep a colour that isn't one.
import fs from "node:fs";
import path from "node:path";
import { DATA } from "../store";

const FILE = () => path.join(DATA, "drive-folder-colours.json");

type Colours = Record<string, string>;

function readAll(): Colours {
  try {
    const n = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    return n && typeof n === "object" && !Array.isArray(n) ? n : {};
  } catch {
    return {};
  }
}
function write(all: Colours) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE(), JSON.stringify(all, null, 2));
}

const key = (drive: string, rel: string) => `${drive}|${rel}`;

/** Every folder colour of one drive: { rel: colour }, for the folder's own paths inside it. */
export function folderColours(drive: string): Colours {
  const out: Colours = {};
  for (const [k, v] of Object.entries(readAll())) {
    const at = k.indexOf("|");
    if (at > 0 && k.slice(0, at) === drive) out[k.slice(at + 1)] = v;
  }
  return out;
}

/** One folder's colour, or null when it wears none. */
export function folderColour(drive: string, rel: string): string | null {
  return readAll()[key(drive, rel)] || null;
}

/** Gives a folder its colour (a hex string, checked by the caller). */
export function setFolderColour(drive: string, rel: string, color: string) {
  const all = readAll();
  all[key(drive, rel)] = color;
  write(all);
}

/** Takes a folder's colour away: it wears its own again. */
export function clearFolderColour(drive: string, rel: string) {
  const all = readAll();
  delete all[key(drive, rel)];
  write(all);
}
