// Where a new project may go (tools of projects.ts in this folder): the path a model gives is made absolute and plain
// first, then checked against the places that must never become a project, whatever the model sends. Nothing here
// changes anything on disk: it only reads (tests/own-where.test.ts calls it directly).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const WIN = process.platform === "win32";
const fold = (p: string) => (WIN ? p.toLowerCase() : p);
/** `child` is `parent` or lies inside it. */
export const inside = (parent: string, child: string) => {
  const r = path.relative(fold(parent), fold(child));
  return r === "" || (r !== ".." && !r.startsWith(`..${path.sep}`) && !path.isAbsolute(r));
};
const same = (a: string, b: string) => fold(path.resolve(a)) === fold(path.resolve(b));

/** A name Windows (and so this app, on any computer) can't give a folder; "" when it can. */
export function badName(name: string): string {
  if (!name.trim()) return "Give the folder a name.";
  if (name === "." || name === "..") return `"${name}" isn't a folder's name.`;
  if (name.length > 120) return "That name is too long for a folder (120 characters at most).";
  if (/[<>:"/\\|?*\u0000-\u001f]/.test(name))
    return `"${name}" can't be a folder's name: it has one of < > : " / \\ | ? * in it.`;
  if (/[. ]$/.test(name)) return `"${name}" can't be a folder's name on Windows: it ends in a dot or a space.`;
  if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i.test(name))
    return `"${name}" is a name Windows keeps for itself.`;
  return "";
}

/** The folders of the system and its programs (never a project, nor anything in them). */
export function systemFolders(): string[] {
  const env = process.env;
  const list = WIN
    ? [
        env.SystemRoot || env.windir || "C:\\Windows",
        env.ProgramFiles,
        env["ProgramFiles(x86)"],
        env.ProgramW6432,
        env.ProgramData,
        env.CommonProgramFiles,
        env["CommonProgramFiles(x86)"],
      ]
    : [
        "/bin",
        "/boot",
        "/dev",
        "/etc",
        "/lib",
        "/lib64",
        "/proc",
        "/sbin",
        "/sys",
        "/usr",
        "/var",
        "/opt",
        "/System",
        "/Library",
        "/Applications",
        "/private",
      ];
  return [...new Set(list.filter((p): p is string => !!p && path.isAbsolute(p)).map((p) => path.resolve(p)))];
}

export interface Known {
  id: string;
  name: string;
  folder: string;
  folders?: { path: string }[];
}
export interface Around {
  /** The projects there are. */
  projects: Known[];
  /** Archmarshal's data folder. */
  data: string;
  home?: string;
  system?: string[];
}
/** Where the folder would be: `folder`, plain and absolute; `exists`: it's there already (a folder); `project`: one
 *  that already is a project (then nothing is to be made). */
export interface Place {
  folder: string;
  exists: boolean;
  project?: Known;
}
export class Refused extends Error {}

/** The folder a request means: `folder` (a full path), or `name` in `parent` (a full path). Throws Refused, saying why,
 *  for every place that may not become a project. */
export function placeOf(req: { folder?: unknown; parent?: unknown; name?: unknown }, around: Around): Place {
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const folderRaw = text(req.folder),
    parentRaw = text(req.parent),
    nameRaw = text(req.name);
  let raw: string;
  if (folderRaw) raw = folderRaw;
  else if (parentRaw && nameRaw) {
    const bad = badName(nameRaw);
    if (bad) throw new Refused(bad);
    raw = path.join(parentRaw, nameRaw);
    if (!path.isAbsolute(parentRaw))
      throw new Refused(`Give the parent folder as a full path (like C:\\Users\\you\\code), not "${parentRaw}".`);
  } else throw new Refused("Say which folder: a full path (folder), or a name in a parent folder (parent and name).");
  if (raw.includes("\0")) throw new Refused("That path has a character no path can have.");
  if (!path.isAbsolute(raw))
    throw new Refused(`Give the folder as a full path (like C:\\Users\\you\\code\\invoices), not "${raw}".`);
  if (WIN && /^[\\/]{2}/.test(raw))
    throw new Refused(
      "A network or device path can't be a project's folder here: give a folder on this computer's drives.",
    );
  if (WIN && /^[a-zA-Z]:(?![\\/])/.test(raw))
    throw new Refused(`Give the folder as a full path with a backslash after the drive (like C:\\code), not "${raw}".`);
  // Plain: "." and ".." worked out, no separator at the end, the drive's letter as Windows writes it.
  let folder = path.resolve(raw);
  if (WIN) folder = folder.replace(/^[a-z]:/, (d) => d.toUpperCase());
  const check = (p: string) => {
    if (path.parse(p).root === p || path.dirname(p) === p)
      throw new Refused(`${p} is the top of a drive: a project needs a folder of its own. Pick or make one inside it.`);
    for (const sys of around.system ?? systemFolders())
      if (inside(sys, p) || inside(p, sys))
        throw new Refused(
          `${p} ${inside(sys, p) ? `is in ${sys}` : `holds ${sys}`}, a folder of the system or its programs: that can't be a project. Pick a folder of your own.`,
        );
    const home = path.resolve(around.home ?? os.homedir());
    if (inside(p, home))
      throw new Refused(
        same(p, home)
          ? `${p} is the whole profile folder: a project needs a folder of its own. Pick or make one inside it (in Documents, say).`
          : `${p} holds the profile folder ${home}: that can't be a project.`,
      );
    const data = path.resolve(around.data);
    if (inside(data, p) || inside(p, data))
      throw new Refused(
        `${p} ${inside(data, p) ? "is" : "holds"} Archmarshal's own data folder (${data}): that can't be a project.`,
      );
  };
  check(folder);
  // What is there now: a file is never made into a folder or replaced; a link is checked where it leads too.
  let st: fs.Stats | null = null;
  try {
    st = fs.statSync(folder);
  } catch (e: any) {
    if (e?.code !== "ENOENT" && e?.code !== "ENOTDIR")
      throw new Refused(`${folder} can't be looked at (${e?.code || e}).`);
  }
  if (st && !st.isDirectory()) throw new Refused(`${folder} is a file, not a folder. Pick another name.`);
  const exists = !!st;
  if (exists) {
    let real = folder;
    try {
      real = fs.realpathSync(folder);
    } catch {
      /* as it is */
    }
    if (!same(real, folder)) check(real);
  } else {
    const bad = badName(path.basename(folder));
    if (bad) throw new Refused(bad);
    const parent = path.dirname(folder);
    let pst: fs.Stats | null = null;
    try {
      pst = fs.statSync(parent);
    } catch {
      /* not there */
    }
    if (!pst)
      throw new Refused(
        `${parent} doesn't exist, so ${path.basename(folder)} can't be made in it. Give a folder that exists to make it in.`,
      );
    if (!pst.isDirectory()) throw new Refused(`${parent} is a file, not a folder.`);
  }
  // The projects there are: the same folder is that project; one inside another is refused, saying which.
  for (const p of around.projects) {
    if (same(p.folder, folder)) return { folder: path.resolve(p.folder), exists: true, project: p };
  }
  for (const p of around.projects) {
    for (const f of [p.folder, ...(p.folders || []).map((x) => x.path)]) {
      if (inside(f, folder))
        throw new Refused(
          `${folder} is inside ${same(f, p.folder) ? "the folder" : "a folder"} of the project "${p.name}" (${f}): a project can't be inside another. Pick a folder outside it, or work in "${p.name}".`,
        );
      if (inside(folder, f))
        throw new Refused(
          `${folder} holds the folder of the project "${p.name}" (${f}): a project can't hold another. Pick a folder of its own.`,
        );
    }
  }
  return { folder, exists };
}

/** Where new projects would naturally go: the folders the existing ones sit in (the most used first: "my code folder"
 *  is that on most computers), then the folder picker's places. */
export function naturalPlaces(
  projects: Known[],
  picker: { path: string; name: string; kind: string }[],
): { path: string; why: string }[] {
  const count = new Map<string, { path: string; n: number }>();
  for (const p of projects) {
    const up = path.dirname(path.resolve(p.folder));
    if (up === path.resolve(p.folder)) continue;
    const k = fold(up),
      was = count.get(k);
    count.set(k, { path: up, n: (was?.n || 0) + 1 });
  }
  const out = [...count.values()]
    .sort((a, b) => b.n - a.n)
    .map((x) => ({ path: x.path, why: `${x.n} project${x.n === 1 ? "" : "s"} there` }));
  for (const pl of picker)
    if (pl.kind !== "drive" && !out.some((o) => same(o.path, pl.path)))
      out.push({ path: pl.path, why: `the folder picker's ${pl.name}` });
  return out;
}
