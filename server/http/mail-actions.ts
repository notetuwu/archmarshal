// What the Mail page does with mail (/api/mail/…): moving, drafting and sending, leaving mailing lists, the model's
// help.
import { type Outgoing, SignedOut, deleteDraft, gmailAccounts, moveThread, saveDraft, sendMail } from "../google";
import { MAIL_TASKS, type MailAsk, mailAi } from "../mail-ai";
import { markOpened, unsubscribe } from "../subscriptions";
import { type Req, type Res, body, json } from "./respond";

export async function mailActions(req: Req, res: Res, url: URL): Promise<boolean> {
  const { method } = req,
    p = url.pathname;
  // Organising a conversation (read, archived, starred, the bin), and sending an email the person wrote. Sending is
  // only ever asked for by the Mail page's Send button (pressed by the page for the chat's mail_send only after the
  // person said yes to it, apps/mail.ts): no tool of the chat and no app reaches this.
  if (
    ["/api/mail/move", "/api/mail/send", "/api/mail/draft", "/api/mail/draft/delete"].includes(p) &&
    method === "POST"
  ) {
    // (A page of another site can't send JSON here unasked; a form could post text, so it's refused outright.)
    if (!/^application\/json\b/i.test(req.headers["content-type"] || ""))
      return json(res, 415, { error: "JSON only." });
    const b = await body(req),
      account = String(b.account || "");
    if (!gmailAccounts().some((a) => a.email === account && !a.expired))
      return json(res, 400, { error: "That account isn't connected (Settings → Accounts)." });
    try {
      if (p === "/api/mail/move") {
        await moveThread(account, String(b.id || ""), String(b.action || ""));
        return json(res, 200, { ok: true });
      }
      // (An email being written is kept under Gmail's Drafts, and taken out again when it's discarded.)
      if (p === "/api/mail/draft") return json(res, 200, await saveDraft(account, b as Outgoing));
      if (p === "/api/mail/draft/delete") {
        await deleteDraft(account, String(b.draftId || ""));
        return json(res, 200, { ok: true });
      }
      return json(res, 200, await sendMail(account, b as Outgoing));
    } catch (e) {
      return json(res, e instanceof SignedOut ? 401 : 400, { error: (e as Error).message });
    }
  }
  // Leaving mailing lists the person ticked in Mail → Subscriptions: one result per line as each is done. Only the
  // senders' own ways found in the mail are used (subscriptions.ts), never links sent from the page.
  if ((p === "/api/mail/unsubscribe" || p === "/api/mail/unsubscribe/opened") && method === "POST") {
    if (!/^application\/json\b/i.test(req.headers["content-type"] || ""))
      return json(res, 415, { error: "JSON only." });
    const b = await body(req);
    if (p === "/api/mail/unsubscribe/opened") {
      markOpened(String(b.account || ""), String(b.address || "").toLowerCase());
      return json(res, 200, { ok: true });
    }
    const picks = (Array.isArray(b.picks) ? b.picks : [])
      .slice(0, 500)
      .map((x: any) => ({ account: String(x?.account || ""), address: String(x?.address || "").toLowerCase() }))
      .filter((x: { address: string }) => x.address);
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" });
    const cancel = new AbortController();
    let finished = false;
    res.on("close", () => {
      if (!finished) cancel.abort(new Error("Cancelled"));
    });
    const send = (ev: object) => {
      try {
        res.write(`${JSON.stringify(ev)}
`);
      } catch {
        /* the page is gone */
      }
    };
    try {
      await unsubscribe(picks, { archive: b.archive === true }, (r) => send({ type: "result", ...r }), cancel.signal);
      send({ type: "done" });
    } catch (e) {
      send({ type: "error", error: (e as Error).message });
    }
    finished = true;
    {
      res.end();
      return true;
    }
  }
  // The model's help in Mail (writing, rewording, summing up): its text, as it's written, one JSON object per line.
  if (p === "/api/mail/ai" && method === "POST") {
    const b = await body(req);
    if (!MAIL_TASKS.includes(b.task)) return json(res, 400, { error: "No such task." });
    if (b.account && !gmailAccounts().some((a) => a.email === b.account && !a.expired))
      return json(res, 400, { error: "That account isn't connected (Settings → Accounts)." });
    res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache" });
    const cancel = new AbortController();
    let finished = false;
    res.on("close", () => {
      if (!finished) cancel.abort(new Error("Cancelled"));
    });
    const send = (ev: object) => {
      try {
        res.write(`${JSON.stringify(ev)}\n`);
      } catch {
        /* the page is gone */
      }
    };
    try {
      await mailAi(b as MailAsk, (delta) => send({ type: "text", delta }), cancel.signal);
      send({ type: "done" });
    } catch (e) {
      if (!cancel.signal.aborted) send({ type: "error", error: (e as Error).message });
    }
    finished = true;
    {
      res.end();
      return true;
    }
  }
  return false;
}
