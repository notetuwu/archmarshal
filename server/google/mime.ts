// Building an email for Gmail (RFC 822): what the person wrote, its headers' words and addresses, and its parts.
import crypto from "node:crypto";
import { sender } from "./parse";

export interface Outgoing {
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  /** The email's text, plain; and as written with its formatting (pictures in the text are data: URLs). */
  text: string;
  html?: string;
  /** Files to attach, as base64. */
  files?: { name: string; type?: string; data: string }[];
  /** Files that go along from an email already in the account (a forward's original, a draft being continued): its
   *  id, and their places among its files. */
  carry?: { id: string; files: number[] };
  /** The email this answers (its id): the answer joins its conversation. */
  reply?: string;
  /** The email this passes on (its id): its text goes under the new one. */
  forward?: string;
  /** Put the original's text under the reply (a forward always carries it). */
  quote?: boolean;
  /** For a draft that's continued: the conversation it's in and the emails it follows, as the draft had them. */
  thread?: string;
  inReplyTo?: string;
  references?: string;
  /** The Gmail draft this was kept as so far: replaced when saved again, removed when sent. */
  draftId?: string;
}
export const oneLine = (s: unknown, max = 2000) =>
  String(s ?? "")
    .replace(/[\r\n\0]+/g, " ")
    .trim()
    .slice(0, max);
/** A header's words: as they are when plain, else as encoded words (RFC 2047), a few characters each. */
export function words(s: string) {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const chars = [...s],
    out: string[] = [];
  for (let i = 0; i < chars.length; i += 12)
    out.push(`=?UTF-8?B?${Buffer.from(chars.slice(i, i + 12).join(""), "utf8").toString("base64")}?=`);
  return out.join("\r\n ");
}
/** "Ann <a@b.c>, d@e.f" as a header's value; throws on anything that isn't an address. */
export function addresses(list: unknown, field: string): string {
  return oneLine(list)
    .split(/[,;](?![^"]*"[^"]*(?:"[^"]*"[^"]*)*$)/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((one) => {
      const who = sender(one),
        address = who.address || one;
      if (!/^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(address))
        throw new Error(`"${one}" (${field}) isn't an email address.`);
      return who.name && who.name !== address
        ? `${/^[\w .'-]+$/.test(who.name) ? `"${who.name}"` : words(who.name)} <${address}>`
        : address;
    })
    .join(", ");
}
export const wrapped = (data: Buffer) => data.toString("base64").replace(/.{76}/g, "$&\r\n");
export const quoted = (text: string) =>
  text
    .split("\n")
    .map((l) => (l ? `> ${l}` : ">"))
    .join("\n");
export const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
/** Formatted text as it may go into an email: nothing that runs. */
export const tame = (html: string) =>
  html
    .replace(/<(script|iframe|object|embed|form)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<(script|iframe|object|embed|form|meta|link|base)\b[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["']?)\s*javascript:[^"'>\s]*/gi, "$1=$2#");
/** Another email's layout as it goes under a reply or a forward: what's inside its body. */
export const inner = (html: string) =>
  tame(html)
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<\/?(html|body|head)\b[^>]*>/gi, "")
    .replace(/<title\b[\s\S]*?<\/title\s*>/gi, "");
export type Blob = { name: string; type: string; data: Buffer };
export const piece = (headers: string[], body: string) => `${headers.join("\r\n")}\r\n\r\n${body}`;
export function several(kind: string, parts: string[]) {
  const edge = `=_${kind}_${crypto.randomBytes(12).toString("hex")}`;
  return piece(
    [`Content-Type: multipart/${kind}; boundary="${edge}"`],
    `${parts.map((p) => `--${edge}\r\n${p}\r\n`).join("")}--${edge}--\r\n`,
  );
}
/** A file's name: plain for programs that only read that, and in full beside it (RFC 2231). */
export function named(f: Blob, how: string) {
  const ascii = f.name.replace(/[^\x20-\x7e]|["\\]/g, "_"),
    full = encodeURIComponent(f.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return [
    `Content-Type: ${f.type}; name="${ascii}"`,
    `Content-Disposition: ${how}; filename="${ascii}"; filename*=UTF-8''${full}`,
    "Content-Transfer-Encoding: base64",
  ];
}
