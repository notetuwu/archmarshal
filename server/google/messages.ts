// Single emails: a list of them (Gmail's search), one in full as text, and its attachments and pictures.
import { gmail } from "./gmail";
import { sender, plain, header, partsOf, contentId } from "./parse";

export interface Mail {
  id: string;
  account: string;
  subject: string;
  /** The sender's name (their address when they gave none). */ from: string;
  address: string;
  date: string;
  snippet: string;
  attachment: boolean;
  unread: boolean;
}

/** What Gmail's own search finds (its search words work: from:, subject:, newer_than:2m, has:attachment), newest first. */
export const searchMail = async (email: string, query: string, max = 10): Promise<Mail[]> =>
  (await listMail(email, query, max)).mails;

/** The same, a page at a time: `next` (when there's more) is handed back as `page` for the following ones. */
export async function listMail(
  email: string,
  query: string,
  max = 10,
  page = "",
): Promise<{ mails: Mail[]; next: string }> {
  const found = await gmail(
    email,
    `/messages?${new URLSearchParams({ maxResults: String(Math.min(30, max)), ...(query.trim() ? { q: query.trim().slice(0, 300) } : { labelIds: "INBOX" }), ...(/^[\w-]{1,200}$/.test(page) ? { pageToken: page } : {}) })}`,
  );
  const ids: string[] = (found.messages || [])
    .map((m: any) => String(m.id))
    .filter((id: string) => /^[\w-]+$/.test(id));
  const mails = await Promise.all(
    ids.map(async (id): Promise<Mail> => {
      const m = await gmail(email, `/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`);
      const who = sender(header(m, "from"));
      return {
        id,
        account: email,
        subject: header(m, "subject") || "(no subject)",
        from: who.name,
        address: who.address,
        date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : "",
        snippet: plain(m.snippet),
        attachment: (m.payload?.parts || []).some((p: any) => p?.filename),
        unread: (m.labelIds || []).includes("UNREAD"),
      };
    }),
  );
  return { mails, next: typeof found.nextPageToken === "string" ? found.nextPageToken : "" };
}

export async function partFile(email: string, id: string, part: any) {
  const data =
    part.body?.data ||
    (part.body?.attachmentId
      ? (await gmail(email, `/messages/${id}/attachments/${encodeURIComponent(String(part.body.attachmentId))}`)).data
      : "");
  return {
    name: String(part.filename || "file"),
    type: String(part.mimeType || "application/octet-stream"),
    data: Buffer.from(String(data || ""), "base64url"),
  };
}
/** One attached file of an email, by its place among the attachments (`files` of readMail). */
export async function mailAttachment(email: string, id: string, n: number) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such email.");
  const part = partsOf(await gmail(email, `/messages/${id}?format=full`)).filter((p) => p.filename)[n];
  if (!part) throw new Error("No such attachment.");
  return partFile(email, id, part);
}
/** A picture an email shows inside its text, by the name the text uses for it. Only pictures are handed out. */
export async function mailInline(email: string, id: string, cid: string) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such email.");
  const part = partsOf(await gmail(email, `/messages/${id}?format=full`)).find(
    (p) => contentId(p) === cid && /^image\/(png|jpe?g|gif|webp)$/i.test(String(p.mimeType)),
  );
  if (!part) throw new Error("No such picture.");
  return partFile(email, id, part);
}

/** One email as text: its words (the plain part, else the HTML with its tags taken out), and its attachments' names. */
export async function readMail(email: string, id: string) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such email.");
  return fullMail(email, await gmail(email, `/messages/${id}?format=full`));
}
export function fullMail(email: string, m: any) {
  const id = String(m.id),
    labels: string[] = m.labelIds || [];
  const parts = partsOf(m),
    who = sender(header(m, "from"));
  const body = (type: string) =>
    parts
      .filter((p) => p.mimeType === type && p.body?.data && !p.filename)
      .map((p) => Buffer.from(String(p.body.data), "base64url").toString("utf8"))
      .join("\n");
  const html = body("text/html");
  const text =
    body("text/plain").trim() ||
    plain(
      html
        .replace(/<(style|script|head)\b[\s\S]*?<\/\1\s*>/gi, "")
        .replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li)\b[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " "),
    )
      .replace(/[ \t]+/g, " ")
      .replace(/\n\s*\n\s*\n+/g, "\n\n");
  return {
    id,
    account: email,
    subject: header(m, "subject") || "(no subject)",
    from: header(m, "from"),
    to: header(m, "to"),
    date: m.internalDate ? new Date(Number(m.internalDate)).toISOString() : "",
    text: text.slice(0, 30_000),
    attachments: parts
      .filter((p) => p.filename)
      .map((p) => String(p.filename))
      .slice(0, 20),
    // For the Mail page: who it's from, the email as its sender laid it out, and the files with their sizes.
    name: who.name,
    address: who.address,
    unread: labels.includes("UNREAD"),
    html: html.slice(0, 2_000_000),
    // (A picture the email shows inside its text isn't listed as a file; `n` stays its place among all of them.)
    files: parts
      .filter((p) => p.filename)
      .slice(0, 40)
      .map((p, n) => ({ n, name: String(p.filename), size: Number(p.body?.size) || 0, cid: contentId(p) }))
      .filter((f) => !f.cid || !html.includes(`cid:${f.cid}`))
      .map(({ cid: _cid, ...f }) => f),
    labels: labels.filter((l) => /^Label_/.test(l)),
    bcc: header(m, "bcc"),
    // For answering it: the conversation it's in, who else got it, where answers should go, and its place in the thread.
    threadId: String(m.threadId || ""),
    cc: header(m, "cc"),
    replyTo: header(m, "reply-to"),
    messageId: header(m, "message-id"),
    references: header(m, "references"),
    mine: labels.includes("SENT"),
    draft: labels.includes("DRAFT"),
  };
}
