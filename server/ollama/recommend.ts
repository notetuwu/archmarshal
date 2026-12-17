// Searching the library (kept six hours), a model's sizes (kept a day), and the models that fit this computer.
import fs from "node:fs";
import path from "node:path";
import {
  type LibraryModel,
  type LibraryTag,
  TAG_FILE,
  tagsKept,
  searchCache,
  page,
  parseSearch,
  parseTags,
} from "./library";

/** Models matching a search, optionally only those with a capability (tools, thinking, vision). Kept for 6 hours. */
export async function searchLibrary(q = "", cap = ""): Promise<LibraryModel[]> {
  const key = `${q}|${cap}`,
    hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.models;
  const qs = new URLSearchParams({ ...(q ? { q } : {}), ...(cap ? { c: cap } : {}) });
  const pages = await Promise.all([1, 2].map((p) => page(`/search?${qs}${p > 1 ? `&p=${p}` : ""}`).catch(() => "")));
  const seen = new Set<string>();
  const models = pages.flatMap(parseSearch).filter((m) => !seen.has(m.name) && seen.add(m.name));
  if (!models.length && !pages.some(Boolean)) throw new Error("Couldn't reach ollama.com");
  searchCache.set(key, { at: Date.now(), models });
  return models;
}
/** A model's sizes and variants. Kept for a day. */
export async function libraryTags(model: string): Promise<LibraryTag[]> {
  const kept = tagsKept(),
    hit = kept[model];
  if (hit && Date.now() - hit.at < 24 * 3600_000) return hit.tags;
  const tags = parseTags(await page(`/library/${encodeURIComponent(model)}/tags`), model);
  kept[model] = { at: Date.now(), tags };
  try {
    fs.mkdirSync(path.dirname(TAG_FILE), { recursive: true });
    fs.writeFileSync(TAG_FILE, JSON.stringify(kept));
  } catch {
    /* asked again next time */
  }
  return tags;
}
const mainTags = (tags: LibraryTag[]) =>
  tags.filter((t) => !/:latest$/.test(t.name) && !t.name.split(":")[1].includes("-"));
/** Room a model needs beyond its download: the context and the runtime. */
const headroomGb = (sizeGb: number) => Math.max(2.5, sizeGb * 0.15);

/** Current models that can use tools and fit this graphics memory, each in the biggest size that fits. The best few. */
export async function recommend(memGb: number, unified = false, count = 4) {
  const usable = unified ? memGb * 0.65 : memGb;
  const models = (await searchLibrary("", "tools"))
    .filter((m) => !m.cloudOnly && m.sizes.length && !m.caps.includes("embedding"))
    .sort(
      (a, b) => Number(b.caps.includes("thinking")) - Number(a.caps.includes("thinking")) || b.downloads - a.downloads,
    )
    .slice(0, 10);
  const picks: {
    model: string;
    tag: string;
    sizeGb: number;
    context: string;
    caps: string[];
    description: string;
    downloads: number;
  }[] = [];
  for (const m of models) {
    const tags = await libraryTags(m.name).catch(() => [] as LibraryTag[]);
    const fits = mainTags(tags)
      .filter((t) => t.sizeGb + headroomGb(t.sizeGb) <= usable)
      .sort((a, b) => b.sizeGb - a.sizeGb);
    if (fits[0])
      picks.push({
        model: m.name,
        tag: fits[0].name,
        sizeGb: fits[0].sizeGb,
        context: fits[0].context,
        caps: m.caps,
        description: m.description,
        downloads: m.downloads,
      });
    if (picks.length >= count + 2) break;
  }
  return picks
    .sort((a, b) => Math.round(b.sizeGb / 4) - Math.round(a.sizeGb / 4) || b.downloads - a.downloads)
    .slice(0, count);
}
