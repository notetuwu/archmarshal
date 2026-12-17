// Searching the web through the SearXNG set up here (Settings → Web search), started if need be.
import { ensureSearxng, searxngInstalled, searxngUrl } from "../searxng";
import { type Hit, siteOf, within } from "./types";

/** Why there's no searching right now, in words for the person. */
const noSearch = () =>
  searxngInstalled()
    ? "Web search couldn't be started (Docker has to be able to run). Settings → Web search shows where it stands."
    : "Web search isn't set up yet. Settings → Web search sets it up.";

let answeredAt = 0;
/** Has SearXNG answering (started if need be); asked again at most once a minute. */
async function ready() {
  if (Date.now() - answeredAt < 60_000) return;
  if (!(await ensureSearxng())) throw new Error(noSearch());
  answeredAt = Date.now();
}

/** Searches the web: the best results first. `news`: only news articles (newest reporting on an event). */
export async function searchWeb(
  query: string,
  o: { signal: AbortSignal; max?: number; news?: boolean },
): Promise<Hit[]> {
  await ready();
  const u = new URL(`${searxngUrl()}/search`);
  u.searchParams.set("q", query);
  u.searchParams.set("format", "json");
  if (o.news) u.searchParams.set("categories", "news");
  let d: any;
  try {
    const res = await fetch(u, { signal: within(o.signal, 25_000) });
    if (!res.ok) throw new Error(`The search engine said ${res.status}.`);
    d = await res.json();
  } catch (e) {
    if (o.signal.aborted) throw e;
    answeredAt = 0;
    throw new Error(
      /said \d+/.test((e as Error).message)
        ? (e as Error).message
        : "The search engine didn't answer. Try again in a moment.",
    );
  }
  const seen = new Set<string>(),
    out: Hit[] = [];
  for (const r of Array.isArray(d?.results) ? d.results : []) {
    const url = typeof r?.url === "string" ? r.url : "";
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    const date =
      typeof r.publishedDate === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.publishedDate)
        ? r.publishedDate.slice(0, 10)
        : undefined;
    out.push({
      url,
      title: String(r.title || url)
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 200),
      snippet: String(r.content || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 400),
      site: siteOf(url),
      ...(date ? { date } : {}),
    });
    if (out.length >= (o.max || 8)) break;
  }
  return out;
}
