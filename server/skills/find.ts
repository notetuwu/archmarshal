// Finding skills for a topic (skills.sh and the person's own places), and a place's whole list.
import { type Offered, type Listed, HEADERS, idOf, each, repoFiles, skillDirs, offeredAt, tree } from "./github";
import { installedSkills } from "./installed";
import { readState, parseSource } from "./state";

/** A skill found for a topic. installs: how many people got it through skills.sh (0: found in the person's own places). */
export interface Found extends Offered {
  installs: number;
  link: string;
}
const searches = new Map<string, { at: number; found: Found[] }>();

/** Skills that fit a topic: from skills.sh (a public directory of skills in GitHub repositories, which is asked with
 *  the topic's words and nothing else), and from the places the person lists in Settings → Skills. Each is looked up
 *  in its repository, so it can be installed from here; one whose repository can't be read is left out. Kept for an
 *  hour, so the list a button was on can be shown again. */
export async function findSkills(query: string): Promise<Found[]> {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80),
    hit = searches.get(q);
  if (!q) return [];
  if (hit && Date.now() - hit.at < 3600e3) return withInstalled(hit.found);
  const words = q.split(" ").filter((w) => w.length > 1);
  const found: Found[] = [];
  const add = (s: Listed, installs: number) => {
    if (!found.some((x) => x.source === s.source && x.path === s.path))
      found.push({ ...s, installed: false, installs, link: `https://github.com/${s.source}/tree/HEAD/${s.path}` });
  };
  // The directory: what it knows by that name, most installed first.
  try {
    const res = await fetch(`https://skills.sh/api/search?q=${encodeURIComponent(q)}`, {
      headers: { "User-Agent": HEADERS["User-Agent"], Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    const d: any = res.ok ? await res.json() : null;
    const hits: { source: string; skillId: string; name: string; installs: number }[] = (
      Array.isArray(d?.skills) ? d.skills : []
    )
      .filter((x: any) => typeof x?.source === "string" && parseSource(x.source) && typeof x.skillId === "string")
      .slice(0, 10)
      .map((x: any) => ({
        source: x.source,
        skillId: x.skillId,
        name: String(x.name || x.skillId),
        installs: Number(x.installs) || 0,
      }));
    // (At most five repositories are opened for one search: each costs one of GitHub's hourly requests.)
    const sources = [...new Set(hits.map((h) => h.source))].slice(0, 5);
    await each(sources, 3, async (source) => {
      try {
        const r = await repoFiles(source),
          dirs = skillDirs(r);
        for (const h of hits.filter((x) => x.source === source)) {
          const dir =
            dirs.find((d2) => (d2.split("/").pop() || "").toLowerCase() === h.skillId.toLowerCase()) ??
            dirs.find((d2) => idOf(d2, r.src.repo) === h.skillId.toLowerCase());
          const s = dir === undefined ? null : await offeredAt(r, dir);
          if (s) add(s, h.installs);
        }
      } catch {
        /* that repository can't be read now: its skills are left out */
      }
    });
  } catch {
    /* the directory doesn't answer: the person's own places are still looked through */
  }
  // The person's own places: what matches every word of the topic.
  for (const source of readState().sources) {
    try {
      for (const s of (await tree(source)).skills)
        if (words.every((w) => `${s.name} ${s.description}`.toLowerCase().includes(w))) add(s, 0);
    } catch {
      /* not readable now */
    }
  }
  found.sort((x, y) => y.installs - x.installs);
  const out = found.slice(0, 8);
  searches.set(q, { at: Date.now(), found: out });
  return withInstalled(out);
}
function withInstalled(found: Found[]): Found[] {
  const have = new Set(installedSkills().map((s) => s.id));
  return found.map((s) => ({ ...s, installed: have.has(s.id) }));
}

export async function catalog(
  source: string,
  fresh: boolean,
): Promise<{ source: string; skills: Offered[]; truncated: boolean }> {
  const t = await tree(source, fresh),
    have = new Set(installedSkills().map((s) => s.id));
  return { source, skills: t.skills.map((s) => ({ ...s, installed: have.has(s.id) })), truncated: false };
}
