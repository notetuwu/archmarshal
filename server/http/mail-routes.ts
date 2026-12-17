// The Mail page's reading (/api/mail/…): conversations, labels, subscriptions, a conversation in full, attachments,
// contacts, drafts.
import {
  SignedOut,
  contacts,
  gmailAccounts,
  listLabels,
  listThreads,
  mailAttachment,
  mailInline,
  readDraft,
  readThread,
  unreadCount,
} from "../google";
import { handleDesk } from "../mail-desk";
import { listSubscriptions } from "../subscriptions";
import { readSettings } from "../store";
import { type Req, type Res, body, json } from "./respond";

/** How many unread conversations each connected inbox has, and in all (an account that can't be asked counts none). */
async function unreadByAccount(accounts: string[]) {
  const by = Object.fromEntries(
    await Promise.all(accounts.map(async (e) => [e, await unreadCount(e).catch(() => 0)])),
  ) as Record<string, number>;
  return { total: Object.values(by).reduce((a, b) => a + b, 0), by };
}

export async function mailRoutes(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  // The Mail page: the connected accounts' conversations, a page at a time (newest first; with a search, what Gmail
  // finds), one conversation in full, and one attached file.
  // What the Mail page shows and what the chat's mail tools ask it to do (mail-desk.ts).
  if (p.startsWith("/api/mail/desk") && (await handleDesk(req, res, p, () => body(req)))) return true;
  if (p.startsWith("/api/mail") && method === "GET") {
    const live = gmailAccounts()
        .filter((a) => !a.expired)
        .map((a) => a.email),
      account = url.searchParams.get("account") || "";
    try {
      if (p === "/api/mail") {
        const from = live.filter((e) => !account || e === account),
          box = url.searchParams.get("box") ?? "INBOX",
          query = url.searchParams.get("q") || "";
        // Where each account's list goes on: a page token per account, as the page got it back from here.
        let pages: Record<string, string> = {};
        try {
          pages = JSON.parse(url.searchParams.get("page") || "{}") || {};
        } catch {
          /* from the start */
        }
        const going = url.searchParams.has("page")
          ? from.filter((e) => typeof pages[e] === "string" && pages[e])
          : from;
        const [got, unread] = await Promise.all([
          Promise.all(
            going.map(async (e) => ({ e, ...(await listThreads(e, { query, box, max: 25, page: pages[e] || "" })) })),
          ),
          // (The inbox's unread count, on the first page only; if it can't be had, the list still shows.)
          url.searchParams.has("page") ? null : unreadByAccount(live),
        ]);
        const next = Object.fromEntries(got.filter((g) => g.next).map((g) => [g.e, g.next]));
        return json(res, 200, {
          accounts: gmailAccounts(),
          threads: got.flatMap((g) => g.threads).sort((a, b) => b.date.localeCompare(a.date)),
          next: Object.keys(next).length ? JSON.stringify(next) : "",
          ...(unread == null ? {} : { unread }),
          signatures: readSettings().mail.signatures,
        });
      }
      // How many unread conversations each inbox has (asked now and then, for the sidebar and for telling of new mail).
      if (p === "/api/mail/unread") return json(res, 200, await unreadByAccount(live));
      // Each account's own labels.
      if (p === "/api/mail/labels")
        return json(
          res,
          200,
          Object.fromEntries(await Promise.all(live.map(async (e) => [e, await listLabels(e).catch(() => [])]))),
        );
      // The mailing lists in the accounts (one, or all with none named): ?fresh=1 looks through the mail again.
      if (p === "/api/mail/subscriptions")
        return json(
          res,
          200,
          await listSubscriptions(
            live.filter((e) => !account || e === account),
            url.searchParams.get("fresh") === "1",
          ),
        );
      if (!live.includes(account))
        return json(res, 400, { error: "That account isn't connected (Settings → Accounts)." });
      // (?message=…: the conversation one email is in, for an email opened from a card in the chat.)
      if (p === "/api/mail/thread")
        return json(
          res,
          200,
          await readThread(
            account,
            url.searchParams.get("id") || url.searchParams.get("message") || "",
            !url.searchParams.get("id"),
          ),
        );
      if (p === "/api/mail/attachment") {
        const file = await mailAttachment(
          account,
          url.searchParams.get("id") || "",
          Number(url.searchParams.get("n")) || 0,
        );
        // Always a download, never shown in the portal's own page (an attachment can be HTML).
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
          "Content-Length": file.data.length,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        });
        {
          res.end(file.data);
          return true;
        }
      }
      // A picture an email shows inside its text (the email's frame asks for it). Pictures only.
      if (p === "/api/mail/inline") {
        const file = await mailInline(account, url.searchParams.get("id") || "", url.searchParams.get("cid") || "");
        res.writeHead(200, {
          "Content-Type": file.type,
          "Content-Length": file.data.length,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=3600",
        });
        {
          res.end(file.data);
          return true;
        }
      }
      // People to suggest while an address is typed, and a draft to go on writing.
      if (p === "/api/mail/contacts") return json(res, 200, await contacts(account));
      if (p === "/api/mail/draft")
        return json(res, 200, await readDraft(account, url.searchParams.get("message") || ""));
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 502, { error: (e as Error).message });
    }
  }
  return false;
}
