// What a project's chat may reach: the folder it works in, the project's other folders, and the files in any of them
// that are kept from the model (Project.hide: keys, .env files, databases, backups). The person sees everything in
// their own file side bar; only the model is kept away.
//
// Kept away three ways, since no single one covers everything the harness can do:
//   - the harness's own deny rules (given to it as settings), which stop its Read, Edit, Write, Grep and Glob tools
//     before anything is asked, in every mode, "Bypass permissions" included;
//   - whatever it does ask about is refused here when it names such a file;
//   - a shell command that names one is always asked, whatever was allowed "always" before. (A command can still get
//     at a file without naming it, and where nothing is asked, in "Bypass permissions", commands aren't checked at all.)
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_HIDE } from "../../shared/projects";
import type { Chat } from "../../shared/types";
import { readProject } from "../projects";

const WIN = process.platform === "win32";

export interface Scope {
  /** The folder the chat works in, and the project's folders besides it (those that are there), each with the name
   *  it's shown by. */
  folder: string;
  extras: { path: string; name: string }[];
  /** The patterns of what's kept from the model; and every folder they hold in. */
  hide: string[];
  roots: string[];
}

/** What a chat may reach. A chat that isn't in a project has its folder, and nothing is kept from it. */
export function scopeOf(chat: Chat, folder: string): Scope {
  const project = chat.project ? readProject(chat.project) : null;
  if (!project) return { folder, extras: [], hide: [], roots: [folder] };
  const used = new Set<string>();
  const extras = (project.folders || [])
    .filter((f) => {
      try {
        return fs.statSync(f.path).isDirectory();
      } catch {
        return false;
      }
    })
    .map((f) => {
      // (Two folders with the same last name: told apart by a number.)
      let name = (f.name || path.basename(f.path) || f.path).trim(),
        n = 2;
      const base = name;
      while (used.has(name.toLowerCase())) name = `${base} ${n++}`;
      used.add(name.toLowerCase());
      return { path: path.resolve(f.path), name };
    });
  const roots = [
    folder,
    ...(path.resolve(project.folder) !== path.resolve(folder) ? [project.folder] : []),
    ...extras.map((e) => e.path),
  ];
  return { folder, extras, hide: project.hide ?? DEFAULT_HIDE, roots };
}

/** A pattern ("**" + "/.env", "*.key", "data/backups/**") as a test of a path relative to a folder, forward slashes. */
function matcher(pattern: string): RegExp {
  let re = "";
  const p = pattern.replace(/\\/g, "/").replace(/^\.?\//, "");
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*" && p[i + 1] === "*") {
      // "**/": any folders, or none; "**" at the end: everything below.
      if (p[i + 2] === "/") {
        re += "(?:.*/)?";
        i += 2;
      } else {
        re += ".*";
        i++;
      }
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`, WIN ? "i" : "");
}
const made = new Map<string, RegExp>();
const test = (pattern: string, rel: string) => {
  let m = made.get(pattern);
  if (!m) {
    m = matcher(pattern);
    if (made.size > 500) made.clear();
    made.set(pattern, m);
  }
  return m.test(rel);
};

/** Whether a file (or folder) is one of those kept from the model: `file` as the harness names it, absolute or
 *  relative to the chat's folder. */
export function hidden(scope: Scope, file: unknown): boolean {
  if (typeof file !== "string" || !file || !scope.hide.length) return false;
  // (Git Bash writes a drive as /c/…)
  const full = path.resolve(scope.folder, WIN ? file.replace(/^\/([a-zA-Z])\//, "$1:/") : file);
  for (const root of scope.roots) {
    const rel = path.relative(root, full);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) continue;
    const posix = rel.split(path.sep).join("/");
    if (scope.hide.some((p) => test(p, posix))) return true;
  }
  return false;
}

/** Whether what a tool is called with names a file that's kept from the model. */
export function namesHidden(scope: Scope, input: any): boolean {
  if (!scope.hide.length || !input || typeof input !== "object") return false;
  return [input.file_path, input.notebook_path, input.path].some((f) => hidden(scope, f));
}

/** Whether a shell command names such a file: any word of it that, read as a path, is one. */
export function commandNamesHidden(scope: Scope, command: unknown): boolean {
  if (typeof command !== "string" || !scope.hide.length) return false;
  const words = command.split(/[\s"'`;|&<>()=,]+/).filter((w) => w && w.length < 400 && !w.startsWith("-"));
  return words.some((w) => hidden(scope, w) || scope.extras.some((e) => hidden({ ...scope, folder: e.path }, w)));
}

/** A path as the harness's permission rules want it: from the top of the disk, forward slashes, "//c/Users/…" on Windows. */
function rulePath(p: string): string {
  const posix = path.resolve(p).split(path.sep).join("/");
  return `/${WIN ? posix.replace(/^([a-zA-Z]):/, (_, d: string) => `/${d.toLowerCase()}`) : posix}`;
}

/** The harness's settings for this chat: its own rules never to read or change what's kept from the model. Null:
 *  nothing is. */
export function denySettings(scope: Scope): object | null {
  if (!scope.hide.length) return null;
  const deny: string[] = [];
  for (const root of scope.roots)
    for (const p of scope.hide) {
      const at = `${rulePath(root)}/${p.replace(/\\/g, "/").replace(/^\.?\//, "")}`;
      deny.push(`Read(${at})`, `Edit(${at})`);
    }
  return { permissions: { deny } };
}

/** A file as a step names it: relative to the chat's folder; in one of the project's other folders, under that
 *  folder's name, with the folder itself as `root`; anywhere else, in full. Forward slashes. */
export function placeOf(
  scope: Scope | undefined,
  folder: string,
  file: unknown,
): { file: string; root?: string } | undefined {
  if (typeof file !== "string" || !file) return undefined;
  const full = path.resolve(folder, file),
    inside = (root: string) => {
      const rel = path.relative(root, full);
      return rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel.split(path.sep).join("/") : null;
    };
  const own = inside(folder);
  if (own) return { file: own };
  for (const e of scope?.extras || []) {
    const rel = inside(e.path);
    if (rel) return { file: `${e.name}/${rel}`, root: e.path };
    if (path.resolve(e.path) === full) return { file: e.name, root: e.path };
  }
  return { file: full.split(path.sep).join("/") };
}

/** What the model is told about its folders, and that some files are kept from it. */
export function scopeWords(scope: Scope, copy: boolean): string {
  if (!scope.extras.length && !scope.hide.length) return "";
  const others = scope.extras.map((e) => `"${e.name}" (${e.path})`).join(", ");
  return `${scope.extras.length ? `\n\nThis project has ${scope.extras.length === 1 ? "another folder" : "other folders"} besides the one you work in (${scope.folder}): ${others}. You can read and change files there too, by their full paths${copy ? `; mind that only the main folder is a copy of your own: changes in ${scope.extras.length === 1 ? `"${scope.extras[0].name}"` : "the other folders"} are made directly in that folder, where the other chats and the user see them at once` : ""}.` : ""}${scope.hide.length ? `\n\nSome files of the project are kept from you by the user's settings (keys and credentials, .env files, databases and their backups): reading or changing them is refused. Don't try to get at their contents another way (a shell command, a copy); work without them, and say so if something can't be done without one.` : ""}`;
}
