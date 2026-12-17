// Finding the lists in a Gmail account: its mail of the last six months with a List-Unsubscribe header, grouped by
// sender, with the ways each offers to leave. Kept for half an hour.
import { gmailApi } from "../google";

const MONTHS = 6,
  MOST = 1500,
  KEEP_MS = 30 * 60_000;

export interface Sub {
  account: string;
  address: string;
  name: string;
  /** How many of their emails came in the last six months, and the newest one's date and subject. */
  count: number;
  date: string;
  subject: string;
  unread: number;
  /** How they can be left: one click, by email, or only on their web page. */
  how: "oneclick" | "mailto" | "web";
  /** The web page, for the person to open themselves (the other ways stay here and are never sent to the page). */
  web?: string;
  /** When it was unsubscribed from here, how, and whether they've written since (two days' grace). */
  done?: { at: string; how: string; since: number };
}
interface Ways {
  oneClick?: string;
  mailto?: string;
  web?: string;
}
export interface Found extends Omit<Sub, "how" | "web" | "done"> {
  ways: Ways;
}

const kept = new Map<string, { at: number; found: Found[] }>();
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" };
const header = (m: any, name: string) =>
  String((m.payload?.headers || []).find((h: any) => String(h.name).toLowerCase() === name)?.value || "")
    .replace(/&(amp|lt|gt|quot|#39);/g, (_m, e: string) => ENT[e])
    .trim();
function sender(from: string) {
  const address = (from.match(/<([^>]+)>\s*$/)?.[1] || (from.includes("@") ? from : "")).trim().toLowerCase();
  return {
    name:
      from
        .replace(/\s*<[^>]*>\s*$/, "")
        .replace(/^"|"$/g, "")
        .trim() || address,
    address,
  };
}
/** "<mailto:a@b?subject=x>, <https://…>" as the ways it offers. */
function ways(list: string, post: string): Ways {
  const out: Ways = {};
  for (const [, link] of list.matchAll(/<\s*([^>\s]+)\s*>/g)) {
    if (/^mailto:/i.test(link) && !out.mailto) out.mailto = link;
    else if (/^https:\/\//i.test(link) && !out.web) out.web = link;
    else if (/^http:\/\//i.test(link) && !out.web) out.web = link;
  }
  if (out.web?.startsWith("https://") && /List-Unsubscribe\s*=\s*One-Click/i.test(post)) out.oneClick = out.web;
  return out;
}

/** One account's lists, looked for again when asked to (`fresh`) or after half an hour. */
export async function scan(email: string, fresh: boolean): Promise<Found[]> {
  const have = kept.get(email);
  if (have && !fresh && Date.now() - have.at < KEEP_MS) return have.found;
  // (Mail with "unsubscribe" anywhere, or in Gmail's tabs for promotions and the like: then only what has the header counts.)
  const q = `(unsubscribe OR category:promotions OR category:social OR category:forums) newer_than:${MONTHS}m -in:sent -in:chats -in:drafts`;
  const ids: string[] = [];
  for (let page = ""; ids.length < MOST;) {
    const got = await gmailApi(
      email,
      `/messages?${new URLSearchParams({ q, maxResults: "500", ...(page ? { pageToken: page } : {}) })}`,
    );
    ids.push(...((got.messages || []) as any[]).map((m) => String(m.id)).filter((id) => /^[\w-]+$/.test(id)));
    page = String(got.nextPageToken || "");
    if (!page) break;
  }
  const by = new Map<string, Found>();
  const heads = ["From", "Subject", "List-Unsubscribe", "List-Unsubscribe-Post"]
    .map((h) => `metadataHeaders=${h}`)
    .join("&");
  // (Twenty at a time: Gmail limits how fast one account may be asked, and gmailApi waits for room.)
  for (let i = 0; i < Math.min(ids.length, MOST); i += 20) {
    const ms = await Promise.all(
      ids.slice(i, i + 20).map((id) => gmailApi(email, `/messages/${id}?format=metadata&${heads}`).catch(() => null)),
    );
    for (const m of ms) {
      const list = m && header(m, "list-unsubscribe");
      if (!list) continue;
      const who = sender(header(m, "from"));
      if (!who.address || who.address === email.toLowerCase()) continue;
      const date = m.internalDate ? new Date(Number(m.internalDate)).toISOString() : "",
        unread = (m.labelIds || []).includes("UNREAD") ? 1 : 0;
      const was = by.get(who.address);
      if (!was) {
        by.set(who.address, {
          account: email,
          address: who.address,
          name: who.name,
          count: 1,
          unread,
          date,
          subject: header(m, "subject"),
          ways: ways(list, header(m, "list-unsubscribe-post")),
        });
        continue;
      }
      was.count++;
      was.unread += unread;
      // The newest email says how to leave (an older one's link may have expired).
      if (date > was.date)
        Object.assign(was, {
          date,
          subject: header(m, "subject"),
          name: who.name || was.name,
          ways: ways(list, header(m, "list-unsubscribe-post")),
        });
    }
  }
  const found = [...by.values()].filter((f) => f.ways.oneClick || f.ways.mailto || f.ways.web);
  kept.set(email, { at: Date.now(), found });
  return found;
}
