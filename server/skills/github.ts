// Getting skills from a GitHub repository: its files (one request, kept six hours), and the skills in it.
import { isScript } from "./installed";
import { readSkillFile } from "./skill-file";
import { parseSource } from "./state";

/** A skill a place offers. path: its folder in the repository ("" when the repository is one skill). */
export interface Offered {
  source: string;
  path: string;
  id: string;
  name: string;
  description: string;
  license: string;
  files: number;
  bytes: number;
  scripts: boolean;
  installed: boolean;
}
export type Listed = Omit<Offered, "installed">;
export interface Repo {
  at: number;
  key: string;
  src: { owner: string; repo: string };
  files: { path: string; size: number }[];
}
export const repos = new Map<string, Repo>();
const lists = new Map<string, { at: number; skills: Listed[] }>();
export const HEADERS = { "User-Agent": "archmarshal", Accept: "application/vnd.github+json" };
export const raw = (src: { owner: string; repo: string }, branch: string, file: string) =>
  `https://raw.githubusercontent.com/${src.owner}/${src.repo}/${encodeURIComponent(branch)}/${file.split("/").map(encodeURIComponent).join("/")}`;
export const idOf = (dir: string, repo: string) =>
  (dir.split("/").pop() || repo)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+/, "")
    .slice(0, 60) || "skill";

/** Runs `work` on each item, a few at a time. */
export async function each<T, R>(items: T[], n: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await work(items[i]);
      }
    }),
  );
  return out;
}

/** The files of a repository, asked of GitHub at most every six hours (one request). */
export async function repoFiles(source: string, fresh = false): Promise<Repo> {
  const src = parseSource(source);
  if (!src) throw new Error("A place to get skills from is a GitHub repository: owner/name.");
  const key = `${src.owner}/${src.repo}`.toLowerCase(),
    hit = repos.get(key);
  if (hit && !fresh && Date.now() - hit.at < 6 * 3600e3) return hit;
  const res = await fetch(`https://api.github.com/repos/${src.owner}/${src.repo}/git/trees/HEAD?recursive=1`, {
    headers: HEADERS,
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 404) throw new Error(`There is no public repository ${src.owner}/${src.repo} on GitHub.`);
  if (res.status === 403 || res.status === 429)
    throw new Error("GitHub answers only so many of these an hour, and that's used up for now. Try again in a while.");
  if (!res.ok) throw new Error(`GitHub said ${res.status}.`);
  const d: any = await res.json();
  const files = (Array.isArray(d.tree) ? d.tree : [])
    .filter((t: any) => t.type === "blob" && typeof t.path === "string")
    .map((t: any) => ({ path: t.path as string, size: Number(t.size) || 0 }));
  const out: Repo = { at: Date.now(), key, src, files };
  repos.set(key, out);
  return out;
}
/** The folders of a repository that are skills (each has a SKILL.md). */
export const skillDirs = (r: Repo) =>
  r.files.filter((f) => /(^|\/)SKILL\.md$/.test(f.path)).map((f) => f.path.replace(/\/?SKILL\.md$/, ""));
/** One skill of a repository, by its folder: its SKILL.md is read for the name and description (null: none there). */
export async function offeredAt(r: Repo, dir: string): Promise<Listed | null> {
  if (!r.files.some((f) => f.path === (dir ? `${dir}/SKILL.md` : "SKILL.md"))) return null;
  try {
    const res = await fetch(raw(r.src, "HEAD", dir ? `${dir}/SKILL.md` : "SKILL.md"), {
      headers: { "User-Agent": HEADERS["User-Agent"] },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const head = readSkillFile(await res.text()),
      own = r.files.filter((f) => !dir || f.path.startsWith(`${dir}/`));
    return {
      source: r.key,
      path: dir,
      id: idOf(dir, r.src.repo),
      name: head.name || idOf(dir, r.src.repo),
      description: head.description,
      license: head.license,
      files: own.length,
      bytes: own.reduce((a, f) => a + f.size, 0),
      scripts: own.some((f) => isScript(f.path)),
    };
  } catch {
    return null;
  }
}
/** Every skill of a repository, with its name and description (each SKILL.md is read; kept for six hours). */
export async function tree(source: string, fresh = false): Promise<{ skills: Listed[] }> {
  const r = await repoFiles(source, fresh),
    hit = lists.get(r.key);
  if (hit && !fresh && hit.at >= r.at) return hit;
  const skills = (await each(skillDirs(r).slice(0, 300), 8, (dir) => offeredAt(r, dir)))
    .filter((s): s is Listed => !!s)
    .sort((a, b) => a.name.localeCompare(b.name));
  const out = { at: Date.now(), skills };
  lists.set(r.key, out);
  return out;
}
