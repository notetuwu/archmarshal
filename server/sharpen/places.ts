// The projects of the person's, and the folders beside them, that a message names (by name, or by a word only one of
// them has).
import fs from "node:fs";
import path from "node:path";
import type { Project } from "../../shared/projects";
import { projectList } from "../projects";

/** Words too common to name a project by themselves. */
const COMMON = new Set(
  "app apps code project projects module modules local test tests main server client data docs site web image layout elements new old copy backup live demo tool tools workspace untitled electron react".split(
    " ",
  ),
);

export interface Place {
  name: string;
  folder: string;
  project: Project | null;
  said: string;
}
const mentioned = (text: string, word: string) =>
  word.length >= 3 &&
  new RegExp(`(^|[^\\p{L}\\p{N}_])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}_])`, "iu").test(text);

/** The projects of the person's, and the folders beside them, that the message names: by a project's name or folder,
 *  or by a word of its own that no other one has ("the planner": the folder whose package is local-trip-planner). */
export function namedPlaces(text: string, here: string): Place[] {
  const projects = projectList(),
    seen = new Set<string>(),
    places: { place: Place; full: string[]; words: string[] }[] = [];
  const key = (f: string) => path.resolve(f).toLowerCase();
  const add = (folder: string, project: Project | null) => {
    if (seen.has(key(folder)) || (here && key(folder) === key(here))) return;
    seen.add(key(folder));
    let pkg = "";
    try {
      const p = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8"));
      if (typeof p?.name === "string") pkg = p.name.replace(/^@[^/]+\//, "");
    } catch {
      /* none */
    }
    const base = path.basename(folder),
      full = [...new Set([project?.name || "", base].filter((n) => n.length >= 3))];
    const words = [
      ...new Set(
        [pkg, ...`${project?.name || ""} ${base} ${pkg}`.split(/[\s_.-]+/)]
          .map((w) => w.toLowerCase())
          .filter((w) => w.length >= 5 && !COMMON.has(w)),
      ),
    ];
    places.push({ place: { name: project?.name || base, folder, project, said: "" }, full, words });
  };
  for (const p of projects) if (fs.existsSync(p.folder)) add(p.folder, p);
  // (The folders beside the projects: where "my code folder" is. Not every one is a project.)
  for (const parent of new Set(projects.map((p) => path.dirname(path.resolve(p.folder))))) {
    let dirs: fs.Dirent[] = [];
    try {
      dirs = fs.readdirSync(parent, { withFileTypes: true });
    } catch {
      /* gone */
    }
    for (const d of dirs.slice(0, 300))
      if (d.isDirectory() && !/^(\.|node_modules$)|\.git$/.test(d.name)) add(path.join(parent, d.name), null);
  }
  const hits: Place[] = [];
  for (const p of places) {
    const by = p.full.find((n) => mentioned(text, n));
    if (by) hits.push({ ...p.place, said: by });
  }
  const taken = new Set(hits.flatMap((h) => [h.name.toLowerCase(), path.basename(h.folder).toLowerCase()]));
  // (A word that more than one has, or that's another's full name, names none of them.)
  const owners = new Map<string, typeof places>();
  for (const p of places) for (const w of p.words) owners.set(w, [...(owners.get(w) || []), p]);
  for (const [w, who] of owners)
    if (who.length === 1 && !taken.has(w) && !hits.some((h) => h.folder === who[0].place.folder) && mentioned(text, w))
      hits.push({ ...who[0].place, said: w });
  return hits.slice(0, 3);
}
