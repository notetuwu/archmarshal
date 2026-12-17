// Drive's settings, kept in data/drive.json: the drives (folders on disk the person added, each with a name and a
// colour) and the pinned folders. The drives are the server's to resolve: a page asks for a drive by its id, never by
// a path.
import fs from "node:fs";
import path from "node:path";
import { writeWhole } from "../files";
import { DATA } from "../store";
import { isSystemDisk, SYSTEM_DISK } from "./private";
import type { DriveState, DriveInfo, DrivePin } from "../../shared/drive";

const FILE = () => path.join(DATA, "drive.json");
/** A colour is a free one, written #rrggbb (the page's colour picker). */
export const HEX = /^#[0-9a-f]{6}$/i;
/** The six colours drives wore before their colour was free (stored then as a number 0–5). A number that is still
 *  there reads as the hex for it (server keeps a drive's colour as hex from the save on); a new drive takes its
 *  first colours from these in turn. */
const PALETTE = ["#d64545", "#e79b2e", "#3ba55d", "#3b82c4", "#9061c9", "#2aa198"];

/** A drive's colour as hex: what's kept is #rrggbb; an old number (0–5) reads as the old palette's colour for it,
 *  and anything else as the first of them. */
function asHex(v: unknown): string {
  if (typeof v === "string" && HEX.test(v)) return v.toLowerCase();
  const n = Math.floor(Number(v));
  return PALETTE[Number.isFinite(n) ? Math.max(0, Math.min(PALETTE.length - 1, n)) : 0];
}

let cur: DriveState | null = null;
function state(): DriveState {
  if (cur) return cur;
  cur = { drives: [], pinned: [] };
  try {
    const old = JSON.parse(fs.readFileSync(FILE(), "utf8"));
    if (Array.isArray(old.drives))
      cur = {
        drives: old.drives.map((d: DriveInfo) => ({ ...d, color: asHex(d.color) })),
        pinned: Array.isArray(old.pinned) ? old.pinned : [],
      };
  } catch {
    /* none yet */
  }
  return cur;
}
function write() {
  writeWhole(FILE(), JSON.stringify(state(), null, 2));
}

export const settings = (): DriveState => ({ drives: [...state().drives], pinned: [...state().pinned] });

/** A folder as a drive: the path must be a folder that is there and not added already, and not the whole disk the system
 *  is on (the sign-ins of every program are on it, and a drive can be shared). */
export function addDrive(name: string, dir: string): DriveInfo {
  const p = path.resolve(
    String(dir || "")
      .trim()
      .replace(/^"|"$/g, ""),
  );
  let st: fs.Stats | null = null;
  try {
    st = fs.statSync(p);
  } catch {
    /* not there */
  }
  if (!st || !st.isDirectory()) throw new Error(`There is no folder at ${p}.`);
  if (isSystemDisk(p))
    throw Object.assign(
      new Error(
        `${SYSTEM_DISK} can't be a drive: your system, programs and sign-ins are on it. Add single folders of it instead.`,
      ),
      { status: 400 },
    );
  const s = state();
  if (s.drives.some((d) => path.resolve(d.path).toLowerCase() === p.toLowerCase()))
    throw new Error("That folder is already a drive.");
  const drive: DriveInfo = {
    id: `d${Date.now().toString(36)}${Math.floor(Math.random() * 97)}`,
    name: String(name || "").trim() || path.basename(p) || p.replace(/[\\/]+$/, "") || p,
    path: p,
    color: PALETTE[s.drives.length % PALETTE.length],
  };
  s.drives.push(drive);
  write();
  return drive;
}

export function removeDrive(id: string) {
  const s = state();
  s.drives = s.drives.filter((d) => d.id !== id);
  s.pinned = s.pinned.filter((p) => p.drive !== id);
  write();
}

/** The drive a request names, or an error saying which. */
export function driveOf(id: string): DriveInfo {
  const d = state().drives.find((x) => x.id === id);
  if (!d) throw Object.assign(new Error("That drive isn't set up."), { status: 409 });
  if (!fs.existsSync(d.path) || !fs.statSync(d.path).isDirectory())
    throw Object.assign(new Error(`The drive ${d.name} (${d.path}) isn't there.`), { status: 409 });
  return d;
}

/** A folder pinned for quick reach: stored as its drive and the path inside it. */
export function addPin(driveId: string, rel: string): DrivePin {
  const s = state();
  const d = s.drives.find((x) => x.id === driveId);
  if (!d) throw new Error("That drive isn't set up.");
  const clean = String(rel || "")
    .split(/[\\/]+/)
    .filter((x) => x && x !== ".")
    .join("/");
  if (clean.split("/").includes("..")) throw new Error("That path isn't allowed.");
  const full = path.join(d.path, clean);
  if (!fs.existsSync(full) || !fs.statSync(full).isDirectory()) throw new Error("That folder isn't there.");
  const existing = s.pinned.find((p) => p.drive === driveId && p.rel === clean);
  if (existing) return existing;
  const pin: DrivePin = {
    id: `p${Date.now().toString(36)}`,
    drive: driveId,
    rel: clean,
    name: clean ? clean.split("/").pop()! : d.name,
  };
  s.pinned.push(pin);
  write();
  return pin;
}

export function removePin(id: string) {
  const s = state();
  s.pinned = s.pinned.filter((p) => p.id !== id);
  write();
}

/** What a drive is called on the page. */
export function renameDrive(id: string, name: string) {
  const d = state().drives.find((x) => x.id === id);
  if (!d) throw new Error("That drive isn't set up.");
  const clean = String(name || "").trim();
  if (!clean) throw new Error("The drive needs a name.");
  d.name = clean;
  write();
}

/** The colour the drive's icon wears: a free one, #rrggbb (anything else is refused). */
export function setColor(id: string, color: string) {
  const d = state().drives.find((x) => x.id === id);
  if (!d) throw new Error("That drive isn't set up.");
  if (typeof color !== "string" || !HEX.test(color))
    throw Object.assign(new Error("A colour is #rrggbb."), { status: 400 });
  d.color = color.toLowerCase();
  write();
}

/** The disks of this computer that could be added whole: the letters that are there (Windows), but for the one the
 *  system is on. Elsewhere there are none to offer: "/" is the system's, and other disks are added by their folder. */
export function availableDrives(): string[] {
  if (process.platform !== "win32") return [];
  const out: string[] = [];
  for (let c = 65; c <= 90; c++) {
    const letter = `${String.fromCharCode(c)}:\\`;
    try {
      if (!isSystemDisk(letter) && fs.statSync(letter).isDirectory()) out.push(letter);
    } catch {
      /* not there */
    }
  }
  return out;
}
