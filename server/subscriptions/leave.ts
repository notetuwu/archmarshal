// The ways of leaving a list from here: one click (a POST to the sender's public https address), an email to the
// address it gives, and archiving its emails in the inbox.
import dns from "node:dns/promises";
import net from "node:net";
import { gmailApi, sendMail } from "../google";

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

export async function oneClick(link: string) {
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

export async function byEmail(account: string, link: string) {
  const [to, query = ""] = link.replace(/^mailto:/i, "").split("?");
  const params = new URLSearchParams(query);
  await sendMail(account, {
    to: decodeURIComponent(to).split(",")[0].trim(),
    subject: params.get("subject") || "unsubscribe",
    text: params.get("body") || "unsubscribe",
  });
}

/** Their emails in the inbox, archived (out of the inbox, still under All mail). */
export async function archive(account: string, address: string) {
  const got = await gmailApi(
    account,
    `/messages?${new URLSearchParams({ q: `from:${address} in:inbox`, maxResults: "500" })}`,
  );
  const ids = ((got.messages || []) as any[]).map((m) => String(m.id));
  if (ids.length)
    await gmailApi(account, "/messages/batchModify", { method: "POST", json: { ids, removeLabelIds: ["INBOX"] } });
  return ids.length;
}
