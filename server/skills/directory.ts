// The public directory (skills.sh), to browse, and what one of its skills says about itself.
// skills.sh lists skills of many GitHub repositories with how often each was installed through it (the nearest thing
// to a rating there is). Browsing asks only the directory (fast, no GitHub requests); what a skill says about itself
// is read from its repository when its row is shown, and its files are listed only when it's installed, because
// GitHub answers no more than 60 listings an hour.
import { repos, HEADERS, raw, repoFiles, skillDirs } from "./github";
import { installedSkills } from "./installed";
import { readSkillFile } from "./skill-file";
import { parseSource } from "./state";

/** A skill as the directory lists it. page: where the directory shows it. */
interface Listing {
  source: string;
  skillId: string;
  name: string;
  installs: number;
  installed: boolean;
  page: string;
}
const listings = new Map<string, { at: number; list: Omit<Listing, "installed">[] }>();
/** What's asked when nothing is typed: a few broad words, merged, the most installed first. */
const POPULAR = ["skill", "code", "design", "write", "test", "docs", "data"];

async function directory(q: string, limit: number): Promise<Omit<Listing, "installed">[]> {
  const res = await fetch(`https://skills.sh/api/search?q=${encodeURIComponent(q)}&limit=${limit}`, {
    headers: { "User-Agent": HEADERS["User-Agent"], Accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`The skills directory (skills.sh) said ${res.status}.`);
  const d: any = await res.json();
  return (Array.isArray(d?.skills) ? d.skills : [])
    .filter(
      (x: any) =>
        typeof x?.source === "string" &&
        parseSource(x.source) &&
        typeof x.skillId === "string" &&
        x.skillId.length <= 80,
    )
    .map((x: any) => ({
      source: x.source as string,
      skillId: x.skillId as string,
      name: String(x.name || x.skillId).slice(0, 80),
      installs: Number(x.installs) || 0,
      page: `https://skills.sh/${x.source}/${encodeURIComponent(x.skillId)}`,
    }));
}
/** The directory's skills for some words, or its most installed ones when none are given. Kept for an hour. */
export async function browse(query: string): Promise<Listing[]> {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 60),
    hit = listings.get(q);
  let list = hit && Date.now() - hit.at < 3600e3 ? hit.list : null;
  if (!list) {
    if (q.length === 1) throw new Error("Type at least two letters.");
    const got = q
      ? await directory(q, 40)
      : (await Promise.all(POPULAR.map((w) => directory(w, 30).catch(() => [])))).flat();
    const seen = new Set<string>();
    list = got.filter((s) => {
      const k = `${s.source}/${s.skillId}`.toLowerCase();
      return seen.has(k) ? false : (seen.add(k), true);
    });
    // (A search keeps the directory's own order, which is by how well it fits; the popular list goes by installs.)
    if (!q) list = list.sort((a, b) => b.installs - a.installs).slice(0, 40);
    if (list.length) listings.set(q, { at: Date.now(), list });
  }
  const have = new Set(installedSkills().map((s) => s.id));
  return list.map((s) => ({ ...s, installed: have.has(s.skillId.toLowerCase()) }));
}

/** What a skill says it is for, read straight from its repository without listing it: its SKILL.md is looked for
 *  where skills usually are. Kept for a day ("" when it isn't in any of those places). */
const descriptions = new Map<string, { at: number; description: string; text: string; dir: string }>();
export const describe = (source: string, skillId: string) => lookup(source, skillId).then((d) => d.description);
/** A listed skill's SKILL.md: its description, its whole text (to read before installing), and its folder in the
 *  repository. */
export async function lookup(
  source: string,
  skillId: string,
): Promise<{ description: string; text: string; dir: string }> {
  const src = parseSource(source);
  if (!src || !/^[\w.\- ]{1,80}$/.test(skillId)) return { description: "", text: "", dir: "" };
  const key = `${src.owner}/${src.repo}/${skillId}`.toLowerCase(),
    hit = descriptions.get(key);
  if (hit && Date.now() - hit.at < 24 * 3600e3) return hit;
  let description = "",
    text = "",
    at = "";
  for (const dir of [`skills/${skillId}`, skillId, `.claude/skills/${skillId}`, `.agents/skills/${skillId}`, ""]) {
    try {
      const res = await fetch(raw(src, "HEAD", dir ? `${dir}/SKILL.md` : "SKILL.md"), {
        headers: { "User-Agent": HEADERS["User-Agent"] },
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) continue;
      const whole = await res.text(),
        head = readSkillFile(whole);
      // (The repository's own SKILL.md at its top is this skill only if it carries its name.)
      if (!dir && head.name.toLowerCase() !== skillId.toLowerCase()) continue;
      description = head.description;
      text = whole;
      at = dir;
      break;
    } catch {
      /* not there, or not now */
    }
  }
  // Not in a usual place (a repository that sorts its skills into folders): its files are listed to find it. A listing
  // is kept for six hours and covers every skill of that repository; new ones are held to 20 an hour, so browsing
  // leaves GitHub's hourly allowance for installing.
  if (!text) {
    const rk = `${src.owner}/${src.repo}`.toLowerCase(),
      known = repos.get(rk);
    const recent = [...repos.values()].filter((r) => Date.now() - r.at < 3600e3).length;
    if (known || recent < 20) {
      try {
        const r = await repoFiles(source),
          want = skillId.toLowerCase();
        const dir = skillDirs(r).find((d) => (d.split("/").pop() || "").toLowerCase() === want);
        if (dir !== undefined) {
          const res = await fetch(raw(r.src, "HEAD", dir ? `${dir}/SKILL.md` : "SKILL.md"), {
            headers: { "User-Agent": HEADERS["User-Agent"] },
            signal: AbortSignal.timeout(15_000),
          });
          if (res.ok) {
            text = await res.text();
            description = readSkillFile(text).description;
            at = dir;
          }
        }
      } catch {
        /* GitHub doesn't answer now: shown without its description */
      }
    }
  }
  const out = { at: Date.now(), description, text, dir: at };
  descriptions.set(key, out);
  return out;
}
