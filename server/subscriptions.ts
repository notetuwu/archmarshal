// Subscriptions: the mailing lists and newsletters in the connected Gmail accounts, and taking the person off them.
//
// A list is any sender whose mail carries a List-Unsubscribe header (what Gmail's own "Unsubscribe" link uses). The
// last six months are looked through, grouped by sender address, the busiest first. Unsubscribing uses what the
// sender offers, best first:
//   - one click (RFC 8058): a POST to the sender's https address, which takes the person off without a page;
//   - an email to the address the sender gives for it (sent from the account, like Gmail does);
//   - a web page only: that can't be done from here safely (it may ask questions), so its link is handed back to open.
// Who was unsubscribed from, and when, is kept in data/unsubscribed.json: a sender still writing days later shows up.
// Optionally their emails already in the inbox are archived (never deleted: they stay under All mail).
import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { gmailAccounts, gmailApi, sendMail } from "./google";
import { DATA } from "./store";

const FILE = path.join(DATA, "unsubscribed.json");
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
interface Found extends Omit<Sub, "how" | "web" | "done"> {
  ways: Ways;
}

type Done = Record<string, { at: string; how: string }>;
const readDone = (): Done => {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")) || {};
  } catch {
    return {};
  }
};
function markDone(account: string, address: string, how: string) {
  const all = readDone();
  all[`${account}|${address}`] = { at: new Date().toISOString(), how };
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(all, null, 2));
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
async function scan(email: string, fresh: boolean): Promise<Found[]> {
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

const view = (f: Found, done: Done): Sub => {
  const d = done[`${f.account}|${f.address}`];
  const { ways: w, ...rest } = f;
  return {
    ...rest,
    how: w.oneClick ? "oneclick" : w.mailto ? "mailto" : "web",
    ...(w.web ? { web: w.web } : {}),
    // (Mail that was already on its way when they were left is forgiven for two days.)
    ...(d
      ? { done: { ...d, since: f.date > new Date(new Date(d.at).getTime() + 2 * 86_400_000).toISOString() ? 1 : 0 } }
      : {}),
  };
};

/** The lists in these accounts, the busiest first. */
export async function listSubscriptions(accounts: string[], fresh = false): Promise<Sub[]> {
  const found = (await Promise.all(accounts.map((a) => scan(a, fresh)))).flat(),
    done = readDone();
  return found.map((f) => view(f, done)).sort((a, b) => b.count - a.count || b.date.localeCompare(a.date));
}

/** No address on this computer or its network: a one-click link is the sender's, but it's this server that asks it. */
async function outside(url: URL) {
  if (url.protocol !== "https:" || url.username || url.password) return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (/^localhost$|\.local$|\.internal$/i.test(host)) return false;
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
  if (!ips.length) return false;
  return ips.every(
    (ip) =>
      !/^(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|::$|f[cd]|fe80:|::ffff:(127|10|192\.168)\.)/i.test(
        ip,
      ),
  );
}

async function oneClick(link: string) {
  const url = new URL(link);
  if (!(await outside(url))) throw new Error("its unsubscribe address isn't a public https one");
  // (No redirects followed: where one leads isn't checked. A redirect counts as accepted, as mail clients do.)
  const res = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": "Mozilla/5.0 (mail client; List-Unsubscribe=One-Click)",
    },
    body: "List-Unsubscribe=One-Click",
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status >= 400) throw new Error(`its server answered ${res.status}`);
}

async function byEmail(account: string, link: string) {
  const [to, query = ""] = link.replace(/^mailto:/i, "").split("?");
  const params = new URLSearchParams(query);
  await sendMail(account, {
    to: decodeURIComponent(to).split(",")[0].trim(),
    subject: params.get("subject") || "unsubscribe",
    text: params.get("body") || "unsubscribe",
  });
}

/** Their emails in the inbox, archived (out of the inbox, still under All mail). */
async function archive(account: string, address: string) {
  const got = await gmailApi(
    account,
    `/messages?${new URLSearchParams({ q: `from:${address} in:inbox`, maxResults: "500" })}`,
  );
  const ids = ((got.messages || []) as any[]).map((m) => String(m.id));
  if (ids.length)
    await gmailApi(account, "/messages/batchModify", { method: "POST", json: { ids, removeLabelIds: ["INBOX"] } });
  return ids.length;
}

export interface Outcome {
  account: string;
  address: string;
  ok: boolean;
  how?: string;
  text: string;
  web?: string;
  archived?: number;
}

/** Takes the person off each of these lists (from what was found, never from links the page sends), one result each. */
export async function unsubscribe(
  picks: { account: string; address: string }[],
  o: { archive?: boolean },
  each: (r: Outcome) => void,
  signal: AbortSignal,
) {
  const live = new Set(
    gmailAccounts()
      .filter((a) => !a.expired)
      .map((a) => a.email),
  );
  const writable = new Set(
    gmailAccounts()
      .filter((a) => !a.expired && !a.readOnly)
      .map((a) => a.email),
  );
  const one = async ({ account, address }: { account: string; address: string }) => {
    const base = { account, address };
    if (!live.has(account)) return each({ ...base, ok: false, text: "That account isn't connected." });
    const f = (await scan(account, false)).find((x) => x.address === address);
    if (!f) return each({ ...base, ok: false, text: "Not on the list any more: look again." });
    let how = "",
      text = "";
    try {
      if (f.ways.oneClick) {
        try {
          await oneClick(f.ways.oneClick);
          how = "oneclick";
          text = "Unsubscribed.";
        } catch (e) {
          if (!f.ways.mailto) throw e;
        }
      }
      if (!how && f.ways.mailto) {
        if (!writable.has(account))
          throw new Error("this one is left by sending an email, and the account is connected for reading only");
        await byEmail(account, f.ways.mailto);
        how = "mailto";
        text = "Unsubscribe email sent.";
      }
      if (!how)
        return each({
          ...base,
          ok: false,
          how: "web",
          web: f.ways.web,
          text: "Only their web page can do it: open it to finish.",
        });
      markDone(account, address, how);
    } catch (e) {
      return each({
        ...base,
        ok: false,
        text: `Couldn't: ${(e as Error).message}.`,
        ...(f.ways.web ? { web: f.ways.web } : {}),
      });
    }
    let archived: number | undefined;
    if (o.archive && writable.has(account)) archived = await archive(account, address).catch(() => undefined);
    each({
      ...base,
      ok: true,
      how,
      text: archived ? `${text} ${archived} email${archived === 1 ? "" : "s"} archived.` : text,
      ...(archived != null ? { archived } : {}),
    });
  };
  // (A few at a time.)
  for (let i = 0; i < picks.length && !signal.aborted; i += 4) await Promise.all(picks.slice(i, i + 4).map(one));
}

/** A web page opened to leave a list counts as done (the person finishes it there). */
export function markOpened(account: string, address: string) {
  if (gmailAccounts().some((a) => a.email === account)) markDone(account, address, "web");
}
