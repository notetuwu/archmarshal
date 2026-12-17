// The git tools' shared helpers: reading what a model said, finding the project and folder it means, running the
// Source control tab's functions with git's refusals in plain words.
import path from "node:path";
import type { Project } from "../../../shared/projects";
import type { GitFile, GitStatus } from "../../../src/code/git-types";
import { keptAway } from "../../code/ask";
import { gitForOwn as G } from "../../code/gitdo";
import { projectList, readProject } from "../../projects";
import { chatInfo, readChat } from "../../store";
import type { OwnContext } from "../tools";
import { Refused } from "../where";

export const str = (description: string) => ({ type: "string", description });
export const text = (v: unknown, max = 200) =>
  typeof v === "string"
    ? v
        .replace(/[\u0000-\u001f]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";
const fold = (p: string) => (process.platform === "win32" ? p.toLowerCase() : p);
const same = (a: string, b: string) => fold(path.resolve(a)) === fold(path.resolve(b));
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const when = (at: number) => new Date(at).toISOString().slice(0, 16).replace("T", " ");
export const ago = (at: number) => {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  return s < 90
    ? `${s} seconds ago`
    : s < 5400
      ? `${Math.round(s / 60)} minutes ago`
      : `${Math.round(s / 3600)} hours ago`;
};
/** The names of some files, for a question ("a.ts, b.ts and 3 more"). */
export const some = (list: string[], most = 12) =>
  list.length > most ? `${list.slice(0, most).join(", ")} and ${list.length - most} more` : list.join(", ");

export const PROJECT = str("The project's name, id or folder. Left out: the project this chat belongs to.");
export const FOLDER = str(
  "Only for a project with more than one folder: which (its path or name). Left out: its main folder.",
);

// ---- Which project, which folder -------------------------------------------------------------------------------------

/** The project a model means (its id, name or folder), or the chat's own when it names none. */
export function projectFor(said: unknown, ctx: OwnContext): Project {
  const q = text(said, 500);
  if (!q) {
    const mine = chatInfo(ctx.chatId)?.project,
      p = mine ? readProject(mine) : null;
    if (p) return p;
    throw new Refused("Say which project: its name or id (projects_list lists them).");
  }
  const all = projectList(),
    low = q.toLowerCase(),
    asPath = path.isAbsolute(q) ? q : "";
  const hit =
    all.find((p) => p.id === q) ||
    all.find((p) => p.name.toLowerCase() === low) ||
    (asPath ? all.find((p) => same(p.folder, asPath)) : undefined) ||
    all.filter((p) => p.name.toLowerCase().includes(low)).find((_, i, l) => l.length === 1);
  if (!hit) throw new Refused(`There is no project "${q.slice(0, 80)}". projects_list shows the ones there are.`);
  return hit;
}

/** The folder of the project to work in: its main one, one of its others, or (a chat of the project in code mode) the
 *  folder that chat works in, which may be a copy of its own. */
export function folderFor(p: Project, said: unknown, ctx: OwnContext): string {
  const chat = readChat(ctx.chatId);
  const own =
    chat?.project === p.id ? (chat.place && !chat.place.ended ? chat.place.path : chat.code?.folder) : undefined;
  const q = text(said, 500);
  if (!q) return ctx.kind === "code" && own ? own : p.folder;
  const others = p.folders || [];
  const hit =
    [p.folder, ...others.map((f) => f.path), ...(own ? [own] : [])].find((f) => path.isAbsolute(q) && same(f, q)) ||
    others.find((f) => (f.name || path.basename(f.path)).toLowerCase() === q.toLowerCase())?.path;
  if (!hit)
    throw new Refused(
      `${q.slice(0, 200)} isn't one of the folders of "${p.name}": ${[p.folder, ...others.map((f) => f.path)].join(", ")}.`,
    );
  return hit;
}

/** Runs one of the Source control tab's functions: what git refused comes back in its plain words. */
export async function g<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (G.isRefusal(e)) throw new Refused(e.message);
    throw e;
  }
}
export async function repoStatus(root: string, p: Project): Promise<GitStatus> {
  const s = await g(() => G.status(G.root(root)));
  if (!s.repo) throw new Refused(`The folder of "${p.name}" (${root}) isn't a git repository.`);
  return s;
}
export const kept = (root: string, f: GitFile) => keptAway(root, f.path) || (!!f.from && keptAway(root, f.from));
export const MARK: Record<GitFile["x"], string> = {
  M: "changed",
  A: "added",
  D: "deleted",
  R: "moved",
  U: "new, not in git yet",
  "!": "in conflict",
};
export const where = (p: Project, root: string) => (same(root, p.folder) ? `"${p.name}"` : `"${p.name}" (${root})`);
