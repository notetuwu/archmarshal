// An email made ready to hand to Gmail: its text, quoted original, pictures and files, and the conversation it joins.
import crypto from "node:crypto";
import { mailAttachment, readMail } from "./messages";
import {
  type Outgoing,
  oneLine,
  words,
  addresses,
  wrapped,
  quoted,
  escaped,
  tame,
  inner,
  type Blob,
  piece,
  several,
  named,
} from "./mime";

/** The email as it's handed to Gmail (RFC 822), and the conversation it joins. A draft may still lack who it's for. */
export async function compose(email: string, o: Outgoing, draft: boolean): Promise<{ raw: string; threadId: string }> {
  const to = addresses(o.to, "To"),
    cc = addresses(o.cc, "Cc"),
    bcc = addresses(o.bcc, "Bcc");
  if (!draft && !to && !cc && !bcc) throw new Error("Who is it for? Add an address.");
  let text = String(o.text || "")
      .replace(/\r\n/g, "\n")
      .slice(0, 500_000),
    html = typeof o.html === "string" && o.html.trim() ? tame(o.html.slice(0, 12_000_000)) : "";
  const origin = o.reply || o.forward ? await readMail(email, String(o.reply || o.forward)) : null;
  const files: Blob[] = (Array.isArray(o.files) ? o.files : []).slice(0, 25).map((f) => ({
    name: oneLine(f?.name, 200) || "file",
    type: /^[\w.+-]+\/[\w.+-]+$/.test(String(f?.type)) ? String(f.type) : "application/octet-stream",
    data: Buffer.from(String(f?.data || ""), "base64"),
  }));
  if (o.carry && /^[\w-]{6,40}$/.test(String(o.carry.id)))
    for (const n of (Array.isArray(o.carry.files) ? o.carry.files : []).slice(0, 25))
      files.push(await mailAttachment(email, o.carry.id, Number(n)));
  if (origin && (o.forward || o.quote)) {
    const when = new Date(origin.date).toUTCString();
    const lead = o.forward
      ? `---------- Forwarded message ----------\nFrom: ${origin.from}\nDate: ${when}\nSubject: ${origin.subject}\nTo: ${origin.to}`
      : `On ${when}, ${origin.from} wrote:`;
    text += o.forward ? `\n\n${lead}\n\n${origin.text}` : `\n\n${lead}\n${quoted(origin.text)}`;
    if (html)
      html += `<br><div>${escaped(lead).replace(/\n/g, "<br>")}</div>${o.forward ? "<br>" : ""}<blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${origin.html ? inner(origin.html) : escaped(origin.text).replace(/\n/g, "<br>")}</blockquote>`;
  }
  // Pictures in the text travel inside the email, and the text points at them by name.
  const inline: (Blob & { cid: string })[] = [];
  html = html.replace(
    /(<img\b[^>]*?\ssrc\s*=\s*)(["'])data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)\2/gi,
    (_m, lead: string, q: string, type: string, data: string) => {
      const cid = `picture${inline.length + 1}.${crypto.randomBytes(6).toString("hex")}@mail`;
      inline.push({
        cid,
        name: `picture${inline.length + 1}.${type.split("/")[1]}`,
        type,
        data: Buffer.from(data, "base64"),
      });
      return `${lead}${q}cid:${cid}${q}`;
    },
  );
  if ([...files, ...inline].reduce((n, f) => n + f.data.length, 0) > 24e6)
    throw new Error("The attachments are too large together (Gmail takes about 24 MB).");

  const follows =
    origin && o.reply && origin.messageId
      ? { reply: origin.messageId, refs: `${origin.references} ${origin.messageId}` }
      : o.inReplyTo
        ? { reply: o.inReplyTo, refs: o.references || o.inReplyTo }
        : null;
  // (No From: Gmail puts the account's own name and address there.)
  const head = [
    ...(to ? [`To: ${to}`] : []),
    ...(cc ? [`Cc: ${cc}`] : []),
    ...(bcc ? [`Bcc: ${bcc}`] : []),
    `Subject: ${words(oneLine(o.subject, 900))}`,
    "MIME-Version: 1.0",
    ...(follows ? [`In-Reply-To: ${oneLine(follows.reply)}`, `References: ${oneLine(follows.refs)}`] : []),
  ];
  const words64 = (type: string, s: string) =>
    piece(
      [`Content-Type: ${type}; charset=UTF-8`, "Content-Transfer-Encoding: base64"],
      wrapped(Buffer.from(s, "utf8")),
    );
  let body = words64("text/plain", text);
  if (html) {
    body = several("alternative", [body, words64("text/html", `<div dir="auto">${html}</div>`)]);
    if (inline.length)
      body = several("related", [
        body,
        ...inline.map((f) => piece([...named(f, "inline"), `Content-ID: <${f.cid}>`], wrapped(f.data))),
      ]);
  }
  if (files.length)
    body = several("mixed", [body, ...files.map((f) => piece(named(f, "attachment"), wrapped(f.data)))]);
  return {
    raw: `${head.join("\r\n")}\r\n${body}`,
    threadId:
      (origin && o.reply ? origin.threadId : "") ||
      (/^[\w-]{6,40}$/.test(String(o.thread || "")) ? String(o.thread) : ""),
  };
}
