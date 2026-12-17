// Writing: sending an email, and keeping it under Gmail's Drafts while it's written.
import crypto from "node:crypto";
import { compose } from "./compose";
import { gmail, writable } from "./gmail";
import { partFile, readMail, fullMail } from "./messages";
import { type Outgoing, inner } from "./mime";
import { header, partsOf, contentId } from "./parse";

/** Hands an email to Gmail as the email itself, with what Gmail should know about it beside it. */
function upload(email: string, pathAndQuery: string, method: string, about: object, raw: string) {
  const outer = `=_send_${crypto.randomBytes(12).toString("hex")}`;
  return gmail(email, pathAndQuery, {
    method,
    base: "https://gmail.googleapis.com/upload/gmail/v1/users/me",
    type: `multipart/related; boundary="${outer}"`,
    body: Buffer.from(
      `--${outer}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(about)}\r\n--${outer}\r\nContent-Type: message/rfc822\r\n\r\n${raw}\r\n--${outer}--\r\n`,
      "utf8",
    ),
  });
}
const draftId = (id: unknown) => (/^[\w-]{1,60}$/.test(String(id || "")) ? String(id) : "");

/** Sends an email from one connected account, as the person wrote it. Only the Mail page's Send button leads here,
 *  and its Unsubscribe button (the email a sender asks for, to take someone off its list). */
export async function sendMail(email: string, o: Outgoing): Promise<{ id: string; threadId: string }> {
  writable(email);
  const { raw, threadId } = await compose(email, o, false);
  const sent = await upload(email, "/messages/send?uploadType=multipart", "POST", threadId ? { threadId } : {}, raw);
  // What was kept of it under Drafts has done its job.
  if (draftId(o.draftId)) await deleteDraft(email, o.draftId!).catch(() => {});
  return { id: String(sent.id || ""), threadId: String(sent.threadId || "") };
}

/** Keeps an email that's being written under Gmail's Drafts (a new draft, or in place of the one it was kept as). */
export async function saveDraft(email: string, o: Outgoing) {
  writable(email);
  const { raw, threadId } = await compose(email, o, true),
    had = draftId(o.draftId);
  const about = { message: threadId ? { threadId } : {} };
  // (A draft that was sent or removed elsewhere meanwhile is kept as a new one.)
  const kept = had
    ? await upload(email, `/drafts/${had}?uploadType=multipart`, "PUT", about, raw).catch(() =>
        upload(email, "/drafts?uploadType=multipart", "POST", about, raw),
      )
    : await upload(email, "/drafts?uploadType=multipart", "POST", about, raw);
  const messageId = String(kept.message?.id || "");
  // Its files are part of the kept draft now: they're told back, to go along from there the next time.
  const files = messageId ? (await readMail(email, messageId)).files : [];
  return { draftId: String(kept.id || ""), messageId, files };
}
export async function deleteDraft(email: string, id: string) {
  writable(email);
  if (draftId(id)) await gmail(email, `/drafts/${draftId(id)}`, { method: "DELETE" });
}
/** A draft to go on writing, by the id of its email: its fields, its text with the pictures in it, its files. */
export async function readDraft(email: string, messageId: string) {
  if (!/^[\w-]{6,40}$/.test(messageId)) throw new Error("No such draft.");
  let id = "",
    page = "";
  for (let i = 0; i < 6 && !id; i++) {
    const got = await gmail(
      email,
      `/drafts?${new URLSearchParams({ maxResults: "100", ...(page ? { pageToken: page } : {}) })}`,
    );
    id = String(((got.drafts || []) as any[]).find((d) => d?.message?.id === messageId)?.id || "");
    page = String(got.nextPageToken || "");
    if (!page) break;
  }
  if (!id) throw new Error("That draft isn't there any more.");
  const raw = await gmail(email, `/messages/${messageId}?format=full`),
    m = fullMail(email, raw);
  let html = m.html;
  for (const p of partsOf(raw).filter(
    (p) => contentId(p) && html.includes(`cid:${contentId(p)}`) && /^image\//.test(String(p.mimeType)),
  )) {
    const f = await partFile(email, messageId, p);
    html = html.split(`cid:${contentId(p)}`).join(`data:${f.type};base64,${f.data.toString("base64")}`);
  }
  return {
    draftId: id,
    messageId,
    thread: m.threadId,
    to: m.to,
    cc: m.cc,
    bcc: m.bcc,
    subject: m.subject === "(no subject)" ? "" : m.subject,
    text: m.text,
    html: html
      ? inner(html)
          .trim()
          .replace(/^<div dir="auto">([\s\S]*)<\/div>$/, "$1")
      : "",
    files: m.files,
    inReplyTo: header(raw, "in-reply-to"),
    references: m.references,
  };
}
