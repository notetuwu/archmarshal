// The project tools' shared helpers (projects.ts): reading what a model said, which project it means, and what's said
// and told when one changed.
import path from "node:path";
import type { Project } from "../../shared/projects";
import { projectList } from "../projects";
import { projectsChanged } from "../runs";
import type { OwnContext } from "./tools";
import { Refused } from "./where";

export const str = (description: string) => ({ type: "string", description });
export const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
export const madeOf = (p: Project) => ({ kind: "project" as const, id: p.id, name: p.name, folder: p.folder });
export const known = () =>
  projectList().map((p) => ({
    id: p.id,
    name: p.name,
    folder: p.folder,
    ...(p.folders?.length ? { folders: p.folders } : {}),
  }));

/** The project a model means: its id, its name, or its folder. */
export function pick(said: unknown): Project {
  const q = text(said, 500),
    all = projectList();
  if (!q) throw new Refused("Say which project: its name or id (projects_list).");
  const low = q.toLowerCase(),
    asPath = path.isAbsolute(q) ? path.resolve(q).toLowerCase() : "";
  const hit =
    all.find((p) => p.id === q) ||
    all.find((p) => p.name.toLowerCase() === low) ||
    (asPath ? all.find((p) => p.folder.toLowerCase() === asPath) : undefined) ||
    all.filter((p) => p.name.toLowerCase().includes(low)).find((_, i, l) => l.length === 1);
  if (!hit) throw new Refused(`There is no project "${q.slice(0, 80)}". projects_list shows the ones there are.`);
  return hit;
}

/** What it says when it changed something, and the left bar is told. */
export function changed(ctx: OwnContext, doing: string) {
  try {
    projectsChanged(ctx.chatId, doing);
  } catch {
    /* the list is read again later anyway */
  }
}
