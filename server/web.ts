// The web, for the chat: searching through the SearXNG set up here (Settings → Web search), and reading a page as
// plain text. Used by the chat's web tools (apps/web.ts) and by deep research (research.ts). Pages are fetched by
// this computer, so only public addresses are opened: a page (or a model misled by one) can't make the portal read
// something on this computer or the home network.
import dns from "node:dns/promises";
import net from "node:net";
import { ensureSearxng, searxngInstalled, searxngUrl } from "./searxng";

export interface Hit {
  url: string;
  title: string;
  snippet: string;
  site: string;
  /** YYYY-MM-DD, when the search engine knows it. */ date?: string;
}
export interface Page {
  url: string;
  title: string;
  site: string;
  date?: string;
  text: string;
}

export const siteOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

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

const within = (signal: AbortSignal, ms: number) => AbortSignal.any([signal, AbortSignal.timeout(ms)]);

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

// ---- Reading a page ----

/** An address on this computer or a private network (never opened for a page). */
function isPrivate(ip: string) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v.startsWith("::ffff:")) return isPrivate(v.slice(7));
  return v === "::" || v === "::1" || /^f[cd]/.test(v) || /^fe[89ab]/.test(v);
}
async function checkPublic(u: URL) {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http and https pages can be read.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!ips.length) throw new Error(`${host} wasn't found.`);
  if (host === "localhost" || ips.some(isPrivate))
    throw new Error("That address is on this computer or the home network: only pages on the internet are read.");
}

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  laquo: "«",
  raquo: "»",
  bdquo: "„",
  euro: "€",
  pound: "£",
  copy: "©",
  reg: "®",
  deg: "°",
  middot: "·",
  bull: "•",
  auml: "ä",
  ouml: "ö",
  uuml: "ü",
  Auml: "Ä",
  Ouml: "Ö",
  Uuml: "Ü",
  szlig: "ß",
  eacute: "é",
  egrave: "è",
  agrave: "à",
  ccedil: "ç",
  ntilde: "ñ",
};
const point = (n: number) => {
  try {
    return n > 0 ? String.fromCodePoint(n) : "";
  } catch {
    return "";
  }
};
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) =>
    e[0] === "#" ? point(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : (NAMED[e] ?? all),
  );

/** What a page says, without what's around it: the article (or main part) when it's marked, as plain text with
 *  headings and list items still recognizable. */
function extract(html: string): { title: string; date?: string; text: string } {
  const meta = (name: string) => {
    const tag = html.match(new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${name}["'][^>]*>`, "i"))?.[0] || "";
    return decode(tag.match(/content=["']([^"']*)["']/i)?.[1] || "").trim();
  };
  const title = (meta("og:title") || decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || ""))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  const when =
    meta("article:published_time") ||
    meta("datePublished") ||
    meta("date") ||
    html.match(/<time[^>]+datetime=["'](\d{4}-\d{2}-\d{2})/i)?.[1] ||
    "";
  let body = html
    .replace(/^[\s\S]*?<body\b[^>]*>/i, "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|svg|template|iframe|nav|footer|aside|form|select|button|figcaption)\b[\s\S]*?<\/\1>/gi,
      " ",
    );
  let marked = false;
  for (const tag of ["article", "main"]) {
    const from = body.search(new RegExp(`<${tag}\\b`, "i"));
    // (A long page may have been cut before the part ends: then to where it was cut.)
    let to = body.toLowerCase().lastIndexOf(`</${tag}>`);
    if (to < from) to = body.length;
    // (Only when it holds a good part of the page: some sites mark a teaser as the article.)
    if (from >= 0 && to - from > 1500) {
      body = body.slice(from, to);
      marked = true;
      break;
    }
  }
  if (!marked) body = body.replace(/<header\b[\s\S]*?<\/header>/gi, " ");
  // (A tag ends at the first ">" that isn't inside one of its quoted values: some pages keep data with ">" in them.)
  const lines = decode(
    body
      .replace(/<\/?[a-z][\w:-]*(?:[^>"']|"[^"]*"|'[^']*')*>/gi, (tag) => {
        const name = tag.match(/^<\/?([a-z][\w:-]*)/i)![1].toLowerCase(),
          close = tag[1] === "/";
        if (/^h[1-6]$/.test(name)) return close ? "\n" : "\n\n## ";
        if (name === "li") return close ? "" : "\n- ";
        return name === "br" || (close && /^(p|div|tr|section|article|blockquote|ul|ol|table)$/.test(name))
          ? "\n"
          : " ";
      })
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\r\f\v]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .split("\n");
  // Menus, language pickers and link lists come out as long runs of list items of a word or two: dropped. (Items
  // with a number in them are kept: they may be the data.)
  const link = (l: string) => l === "-" || (/^- /.test(l) && l.length < 34 && !/\d/.test(l));
  const kept: string[] = [];
  for (let i = 0; i < lines.length;) {
    let j = i,
      items = 0;
    while (j < lines.length && (lines[j] === "" || link(lines[j]))) {
      if (lines[j]) items++;
      j++;
    }
    if (items >= 6) {
      i = j;
      kept.push("");
      continue;
    }
    kept.push(lines[i++]);
  }
  const text = kept
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, ...(/^\d{4}-\d{2}-\d{2}/.test(when) ? { date: when.slice(0, 10) } : {}), text };
}

const MAX_BYTES = 2_000_000;

/** Opens a page on the internet and returns what it says as plain text. Throws (in words for the person) when it
 *  can't be opened, isn't text, or has nothing to read without running its scripts. */
export async function readPage(address: string, signal: AbortSignal): Promise<Page> {
  let u: URL;
  try {
    u = new URL(address);
  } catch {
    throw new Error("That isn't a web address.");
  }
  const stop = within(signal, 20_000);
  let res: Response | null = null;
  try {
    // (Redirects are followed by hand, so each address on the way is checked too.)
    for (let hop = 0, again = true; hop < 6; hop++) {
      await checkPublic(u);
      res = await fetch(u, {
        signal: stop,
        redirect: "manual",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5",
          "Accept-Language": "en,de;q=0.8,*;q=0.5",
        },
      });
      // "Too many requests right now" (several pages of one site read at once): once more, after a moment.
      if ((res.status === 429 || res.status === 503) && again) {
        again = false;
        await res.body?.cancel().catch(() => {});
        await new Promise<void>((done, fail) => {
          const t = setTimeout(done, 2500);
          stop.addEventListener(
            "abort",
            () => {
              clearTimeout(t);
              fail(stop.reason);
            },
            { once: true },
          );
        });
        continue;
      }
      const to = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
      if (!to) break;
      await res.body?.cancel().catch(() => {});
      u = new URL(to, u);
      res = null;
    }
    if (!res) throw new Error("The page keeps redirecting.");
    if (!res.ok)
      throw new Error(
        `The site answered ${res.status}${res.status === 403 || res.status === 401 || res.status === 429 ? " (it doesn't let programs read it)" : ""}.`,
      );
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (type && !/text\/|xhtml|xml/.test(type)) throw new Error(`It isn't a page of text (${type.split(";")[0]}).`);
    const reader = res.body!.getReader(),
      chunks: Uint8Array[] = [];
    for (let size = 0; size < MAX_BYTES;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    await reader.cancel().catch(() => {});
    const bytes = Buffer.concat(chunks);
    const charset =
      type.match(/charset=["']?([\w-]+)/)?.[1] ||
      bytes
        .subarray(0, 2000)
        .toString("latin1")
        .match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ||
      "utf-8";
    let raw: string;
    try {
      raw = new TextDecoder(charset).decode(bytes);
    } catch {
      raw = bytes.toString("utf8");
    }
    const got = /text\/plain/.test(type)
      ? ({ title: "", text: raw.trim() } as ReturnType<typeof extract>)
      : extract(raw);
    if (got.text.length < 200)
      throw new Error("The page has almost no text (it may only show something once its scripts run).");
    return {
      url: u.href,
      site: siteOf(u.href),
      title: got.title || siteOf(u.href),
      ...(got.date ? { date: got.date } : {}),
      text: got.text,
    };
  } catch (e) {
    if (signal.aborted) throw e;
    const msg = (e as Error).message || "";
    throw new Error(
      (e as Error).name === "TimeoutError" || /aborted|timeout/i.test(msg)
        ? "The site took too long to answer."
        : /fetch failed/i.test(msg)
          ? "The site couldn't be reached."
          : msg,
    );
  }
}
