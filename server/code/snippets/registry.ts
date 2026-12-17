// Open VSX (open-vsx.org): fetching from it, only from its own addresses and never more than a limit, and searching
// its Snippets category.
import { Bad, ID, mb } from "./common";
import { readState } from "./state";

export const REGISTRY = "https://open-vsx.org";
export const MAX_VSIX = 25 * 1024 * 1024,
  MAX_ENTRY = 8 * 1024 * 1024,
  MAX_SNIPPET_BYTES = 16 * 1024 * 1024,
  MAX_PACK_FILES = 60,
  MAX_PACK_SNIPPETS = 10000;
export const allowed = (host: string) =>
  host === "open-vsx.org" || host.endsWith(".open-vsx.org") || host === "openvsx.eclipsecontent.org";
export const UNREACHABLE =
  "Open VSX (open-vsx.org) can't be reached. Check the internet connection, or try again in a while.";

/** Something from Open VSX, at most `max` bytes. Redirects are followed only to Open VSX's own addresses. */
export async function fetchFrom(url: string, max: number, what: string): Promise<Buffer> {
  for (let hop = 0; hop < 5; hop++) {
    const u = new URL(url);
    if (u.protocol !== "https:" || !allowed(u.hostname))
      throw new Bad(
        502,
        `Open VSX sent the ${what} on to ${u.hostname}, which isn't one of its own addresses, so it wasn't fetched.`,
      );
    let res: Response;
    try {
      res = await fetch(u, {
        redirect: "manual",
        signal: AbortSignal.timeout(what === "search" ? 15_000 : 60_000),
        headers: { "User-Agent": "Archmarshal (code editor snippets)" },
      });
    } catch (e) {
      throw new Bad(
        502,
        (e as Error).name === "TimeoutError"
          ? "Open VSX (open-vsx.org) took too long to answer. Try again in a while."
          : UNREACHABLE,
      );
    }
    const to = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && to) {
      url = new URL(to, u).href;
      continue;
    }
    if (res.status === 404) throw new Bad(404, "Open VSX doesn't have that extension (anymore).");
    if (res.status === 429)
      throw new Bad(503, "Open VSX asks to wait a little (too many requests at once). Try again in a minute.");
    if (!res.ok || !res.body)
      throw new Bad(502, `Open VSX answered with an error (${res.status}). Try again in a while.`);
    const len = Number(res.headers.get("content-length") || 0);
    if (len > max) {
      void res.body.cancel();
      throw new Bad(413, `The ${what} is ${mb(len)}: more than the ${mb(max)} it may be.`);
    }
    const chunks: Buffer[] = [];
    let got = 0;
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        got += chunk.length;
        if (got > max) throw new Bad(413, `The ${what} is more than the ${mb(max)} it may be.`);
        chunks.push(Buffer.from(chunk));
      }
    } catch (e) {
      if (e instanceof Bad) throw e;
      throw new Bad(502, `The ${what} from Open VSX broke off. Try again.`);
    }
    return Buffer.concat(chunks);
  }
  throw new Bad(502, "Open VSX sent it on too many times. Try again in a while.");
}
export async function fetchJson(url: string, what: string): Promise<any> {
  const buf = await fetchFrom(url, 4 * 1024 * 1024, what);
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    throw new Bad(502, "Open VSX answered with something that isn't what it usually sends. Try again in a while.");
  }
}

export async function search(q: string, offset: number) {
  const params = new URLSearchParams({
    category: "Snippets",
    query: q.slice(0, 200),
    size: "20",
    offset: String(Math.max(0, Math.min(offset, 2000))),
  });
  const r = await fetchJson(`${REGISTRY}/api/-/search?${params}`, "search");
  const have = new Set(readState().packs.map((p) => p.id));
  const results = (Array.isArray(r?.extensions) ? r.extensions : [])
    .filter((e: any) => typeof e?.namespace === "string" && typeof e?.name === "string")
    .map((e: any) => {
      const id = `${e.namespace}.${e.name}`;
      return {
        id,
        title: String(e.displayName || e.name),
        publisher: String(e.namespace),
        description: String(e.description || ""),
        version: String(e.version || ""),
        downloads: Number(e.downloadCount) || 0,
        rating: typeof e.averageRating === "number" ? e.averageRating : null,
        reviews: Number(e.reviewCount) || 0,
        verified: !!e.verified,
        deprecated: !!e.deprecated,
        installed: have.has(id),
      };
    })
    .filter((e: { id: string }) => ID.test(e.id));
  return { total: Number(r?.totalSize) || results.length, results };
}
