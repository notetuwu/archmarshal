// What reads the screen and the pointer, for screen_look (screen.ts): the pictures of a screen, with a ring where the
// mouse points. Tests put their own camera in.
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import type { Picture } from "../../shared/types";
import { Refused } from "./where";

/** The longer side of the whole screen's picture at most (as for pictures the person attaches: ChatView.tsx, shrink),
 *  and how much around the pointer the close-up shows. */
const MOST = 1568,
  NEAR = { width: 960, height: 640 };

/** Where the mouse points: the screen's place as Windows tells it, and where on it (0 to 1, so that a scaled display,
 *  which is told of in other units, makes no difference). */
export interface Pointer {
  x: number;
  y: number;
  width: number;
  height: number;
  across: number;
  down: number;
}
export interface Shot {
  pictures: Picture[];
  screen: number;
  screens: number;
  width: number;
  height: number;
  /** The pointer is on it, marked. */ pointed: boolean;
}

/** The library that reads the screen; null where it can't be loaded (then the tool isn't offered). */
let loaded: typeof import("node-screenshots") | null | undefined;
function library() {
  if (loaded === undefined)
    try {
      loaded = createRequire(import.meta.url)("node-screenshots") as typeof import("node-screenshots");
    } catch {
      loaded = null;
    }
  return loaded;
}

const POINTER =
  'Add-Type -AssemblyName System.Windows.Forms; $p = [System.Windows.Forms.Cursor]::Position; $b = [System.Windows.Forms.Screen]::FromPoint($p).Bounds; "$($p.X) $($p.Y) $($b.X) $($b.Y) $($b.Width) $($b.Height)"';
/** Where the mouse is now; null when that can't be told (only on Windows so far). */
function pointer(): Promise<Pointer | null> {
  if (process.platform !== "win32") return Promise.resolve(null);
  return new Promise((done) =>
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", POINTER],
      { windowsHide: true, timeout: 5000 },
      (e, out) => {
        const [px, py, x, y, width, height] = String(out || "")
          .trim()
          .split(/\s+/)
          .map(Number);
        done(
          e || !(width > 0) || !(height > 0)
            ? null
            : { x, y, width, height, across: (px - x) / width, down: (py - y) / height },
        );
      },
    ),
  );
}

/** A ring with a dot in it, dark and light so it shows on anything; what's under it stays readable. */
export const ring = (w: number, h: number, x: number, y: number, r: number) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><g fill="none"><circle cx="${x}" cy="${y}" r="${r}" stroke="#fff" stroke-width="7"/><circle cx="${x}" cy="${y}" r="${r}" stroke="#f0f" stroke-width="4"/></g><circle cx="${x}" cy="${y}" r="3" fill="#f0f" stroke="#fff"/></svg>`,
  );

/** The pictures of a screen: the one given (1: the main one, then from left to right), else the one pointed at, else
 *  the main one. `whole`: the whole screen too when it's pointed at, not only what's around the pointer. */
async function take(want: number | undefined, at: Pointer | null, whole = true): Promise<Shot> {
  const lib = library();
  if (!lib) throw new Refused("The screen can't be read on this computer.");
  const all = lib.Monitor.all().sort(
    (a, b) => Number(b.isPrimary()) - Number(a.isPrimary()) || a.x() - b.x() || a.y() - b.y(),
  );
  if (!all.length) throw new Refused("No screen was found.");
  if (want && want > all.length) throw new Refused(`There is no screen ${want}: this computer has ${all.length}.`);
  // (The screen pointed at: the one whose place is nearest to what Windows told.)
  const off = (m: (typeof all)[number]) => Math.abs(m.x() - at!.x) + Math.abs(m.y() - at!.y);
  const pointedAt = at ? all.indexOf([...all].sort((a, b) => off(a) - off(b))[0]) : -1;
  const n = want ? want - 1 : Math.max(0, pointedAt),
    pointed = !!at && n === pointedAt;
  const { default: sharp } = await import("sharp");
  let raw: Buffer, width: number, height: number;
  try {
    const image = await all[n].captureImage();
    raw = await image.toRaw();
    width = image.width;
    height = image.height;
  } catch {
    throw new Refused("The screen couldn't be read. It may be locked, or Archmarshal may not be allowed to see it.");
  }
  const full = () => sharp(raw, { raw: { width, height, channels: 4 } });
  const picture = async (img: import("sharp").Sharp): Promise<Picture> => ({
    type: "image/jpeg",
    data: (await img.flatten().jpeg({ quality: 85 }).toBuffer()).toString("base64"),
  });
  const k = Math.min(1, MOST / Math.max(width, height)),
    w = Math.round(width * k),
    h = Math.round(height * k);
  const small = full().resize(w, h);
  if (!pointed) return { pictures: [await picture(small)], screen: n + 1, screens: all.length, width, height, pointed };
  const within = (v: number, most: number) => Math.max(0, Math.min(most - 1, Math.round(v * most)));
  const x = within(at!.across, width),
    y = within(at!.down, height);
  const cw = Math.min(NEAR.width, width),
    ch = Math.min(NEAR.height, height);
  const left = Math.max(0, Math.min(width - cw, x - Math.round(cw / 2))),
    top = Math.max(0, Math.min(height - ch, y - Math.round(ch / 2)));
  return {
    pictures: await Promise.all([
      ...(whole ? [picture(small.composite([{ input: ring(w, h, Math.round(x * k), Math.round(y * k), 16) }]))] : []),
      picture(
        full()
          .extract({ left, top, width: cw, height: ch })
          .composite([{ input: ring(cw, ch, x - left, y - top, 22) }]),
      ),
    ]),
    screen: n + 1,
    screens: all.length,
    width,
    height,
    pointed,
  };
}
/** What reads the screen and the pointer; tests put their own in. */
export const camera = { ready: () => !!library(), pointer, take };
