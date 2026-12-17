// Files kept from the model by a project's patterns, as the editor's quick questions (ask/) and suggestions
// (complete/) check them: the projects are read from data/projects (kept 5 seconds), and a folder's project found.
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_HIDE, type Project } from "../../shared/projects";
import { DATA } from "../store";
import { hidden } from "./scope";

const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
let projects: { at: number; list: Project[] } | null = null;
function allProjects(): Project[] {
  if (projects && Date.now() - projects.at < 5000) return projects.list;
  const dir = path.join(DATA, "projects"),
    list: Project[] = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => n.endsWith(".json"));
  } catch {
    /* no projects yet */
  }
  for (const n of names)
    try {
      const p = JSON.parse(fs.readFileSync(path.join(dir, n), "utf8"));
      if (p && typeof p.folder === "string") list.push(p);
    } catch {
      /* a broken one: skipped */
    }
  projects = { at: Date.now(), list };
  return list;
}
/** Whether a file of a folder is kept from the model by the project the folder belongs to. A chat's own copy of a
 *  project (under data/worktrees) isn't told apart here: every project's patterns hold there. */
export function keptAway(rootRaw: unknown, relRaw: unknown): boolean {
  if (typeof rootRaw !== "string" || typeof relRaw !== "string" || !rootRaw || !relRaw || relRaw.includes("\0"))
    return false;
  const root = path.resolve(rootRaw),
    same = (a: string) => fold(path.resolve(a)) === fold(root);
  const inTrees = fold(root).startsWith(fold(path.join(DATA, "worktrees") + path.sep));
  const hide = new Set<string>();
  for (const p of allProjects())
    if (inTrees || same(p.folder) || (p.folders || []).some((f) => same(f.path)))
      for (const h of p.hide ?? DEFAULT_HIDE) hide.add(h);
  if (!hide.size) return false;
  return hidden({ folder: root, extras: [], hide: [...hide], roots: [root] }, path.join(root, relRaw));
}
/** The project a folder is (its main folder or one of its others), when it's one. */
export function projectOf(rootRaw: unknown): Project | null {
  if (typeof rootRaw !== "string" || !rootRaw || !path.isAbsolute(rootRaw)) return null;
  const root = fold(path.resolve(rootRaw)),
    same = (a: string) => fold(path.resolve(a)) === root;
  projects = null;
  return allProjects().find((p) => same(p.folder) || (p.folders || []).some((f) => same(f.path))) || null;
}
