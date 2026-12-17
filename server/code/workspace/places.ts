// Looking for a folder: the folder picker's starting points, the folders in one, and a new folder anywhere.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { FolderList, Place } from "../../../shared/code";
import { WIN, MAX_ENTRIES, byName, Bad, isDir, lstat, fold, plain } from "./common";
import { rootOf } from "./inside";

// ---- Looking for a folder --------------------------------------------------------------------------------------------

/** The starting points of the folder picker: home, Desktop, Documents, where the code is kept if that's plain, the drives. */
export function places(): Place[] {
  const home = os.homedir(),
    out: Place[] = [];
  const add = (p: string | undefined, name: string, kind: Place["kind"]) => {
    if (!p || !isDir(p)) return false;
    const full = path.resolve(p);
    if (!out.some((x) => fold(x.path) === fold(full))) out.push({ path: full, name, kind });
    return true;
  };
  add(home, "Home", "home");
  // (OneDrive moves Desktop and Documents into its own folder on some computers.)
  const cloud = process.env.OneDrive || process.env.OneDriveConsumer;
  for (const name of ["Desktop", "Documents", "Pictures", "Downloads"])
    add(path.join(home, name), name, "folder") || (cloud && add(path.join(cloud, name), name, "folder"));
  for (const p of [
    "Documents/code",
    "code",
    "Code",
    "Documents/GitHub",
    "source/repos",
    "Projects",
    "projects",
    "dev",
    "src",
    "repos",
    "git",
  ]) {
    const full = path.join(home, p);
    if (add(full, path.basename(full), "folder")) break;
  }
  add(cloud, "OneDrive", "folder");
  add(process.env.OneDriveCommercial, "OneDrive (work)", "folder");
  if (WIN) {
    for (let c = 67; c <= 90; c++) {
      const d = `${String.fromCharCode(c)}:\\`;
      if (fs.existsSync(d)) out.push({ path: d, name: `${String.fromCharCode(c)}:`, kind: "drive" });
    }
  } else if (process.platform === "darwin") {
    try {
      for (const v of fs.readdirSync("/Volumes")) add(path.join("/Volumes", v), v, "drive");
    } catch {
      /* none */
    }
  } else add("/", "Computer", "drive");
  return out;
}

/** Folders of Windows itself that only get in the way of looking for a project (most can't even be opened). */
const SYSTEM =
  /^(system volume information|recovery|config\.msi|documents and settings|application data|local settings|my documents|nethood|printhood|recent|sendto|start menu|templates|cookies|msocache|perflogs)$/i;

/** The folders in a folder (no path: in home). Hidden ones and the system's are left out. */
export function folders(raw: string | null, withFiles: boolean) {
  const p = raw ? rootOf(raw) : os.homedir();
  let names: fs.Dirent[];
  try {
    names = fs.readdirSync(p, { withFileTypes: true });
  } catch (e: any) {
    throw new Bad(
      400,
      e?.code === "EPERM" || e?.code === "EACCES" ? "This folder can't be opened (no permission)." : plain(e).error,
    );
  }
  let list: { name: string; path: string; modified?: number }[] = [],
    files: { name: string; path: string; size: number; modified: number }[] = [];
  for (const d of names) {
    if (d.name.startsWith(".") || d.name.startsWith("$") || (WIN && SYSTEM.test(d.name))) continue;
    const full = path.join(p, d.name);
    if (d.isDirectory() || (d.isSymbolicLink() && isDir(full))) list.push({ name: d.name, path: full });
    else if (withFiles && !/^(desktop\.ini|thumbs\.db|ntuser\..*)$/i.test(d.name))
      files.push({ name: d.name, path: full, size: 0, modified: 0 });
  }
  list = list.sort((a, b) => byName.compare(a.name, b.name)).slice(0, MAX_ENTRIES);
  files = files.sort((a, b) => byName.compare(a.name, b.name)).slice(0, 500);
  for (const f of list) {
    try {
      f.modified = fs.statSync(f.path).mtimeMs;
    } catch {
      /* can't be looked at */
    }
  }
  files = files.filter((f) => {
    try {
      const st = fs.statSync(f.path);
      f.size = st.size;
      f.modified = st.mtimeMs;
      return st.isFile();
    } catch {
      return false;
    }
  });
  const parent = path.dirname(p);
  return {
    path: p,
    parent: parent === p ? "" : parent,
    folders: list,
    ...(withFiles ? { files } : {}),
    git: fs.existsSync(path.join(p, ".git")),
  } satisfies FolderList;
}

/** POST /api/code/mkdir: one new, plain folder in a folder that exists (the picker's "New folder"). */
export function mkdir(b: any): { path: string } {
  const parent = rootOf(b?.path),
    name = typeof b?.name === "string" ? b.name.trim() : "";
  if (!name || name === "." || name === "..") throw new Bad(400, "Give the folder a name.");
  if (
    name.length > 120 ||
    /[<>:"/\\|?*\u0000-\u001f]/.test(name) ||
    /[. ]$/.test(name) ||
    /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i.test(name)
  )
    throw new Bad(400, "That name can't be used for a folder.");
  const full = path.join(parent, name);
  if (path.dirname(full) !== parent && fold(path.dirname(full)) !== fold(parent))
    throw new Bad(400, "That name can't be used for a folder.");
  if (lstat(full)) throw new Bad(409, "There's already something with that name here.");
  fs.mkdirSync(full);
  return { path: full };
}
