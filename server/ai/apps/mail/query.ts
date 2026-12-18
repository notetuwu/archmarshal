// The search, from what the person described (Gmail's words), the list it finds, and the list "the second one" counts in.
import type { DeskItem } from "../../../shared/mail-desk";
import { type Thread, listThreads } from "../../google";
import { deskPages, deskState } from "../../mail-desk";
import { text, when } from "./util";
// ---- The search, from what the person described ----------------------------------------------------------------------

/** A value as Gmail's search takes it after a word like from: (several words in quotes). */
const term = (v: string) => (/[\s()]/.test(v) ? `"${v.replace(/"/g, "")}"` : v);
const ymd = (v: string) => {
  const m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return m ? `${m[1]}/${m[2].padStart(2, "0")}/${m[3].padStart(2, "0")}` : "";
};
export const PLACES = ["inbox", "sent", "drafts", "starred", "spam", "trash", "anywhere"];
/** What the model was told about the mail it looks for, as the search Mail's search field takes (Gmail's words). */
export function mailQuery(a: Record<string, unknown>): string {
  const parts: string[] = [];
  const from = text(a.from, 120),
    to = text(a.to, 120),
    subject = text(a.subject, 200),
    plain = text(a.words, 300),
    raw = text(a.query, 300);
  if (from) parts.push(`from:${term(from)}`);
  if (to) parts.push(`to:${term(to)}`);
  if (subject) parts.push(`subject:${/\s/.test(subject) ? `(${subject.replace(/[()]/g, "")})` : subject}`);
  if (plain) parts.push(plain);
  const year = Math.round(Number(a.year));
  if (year >= 1990 && year <= 2100) parts.push(`after:${year}/01/01`, `before:${year + 1}/01/01`);
  const after = ymd(text(a.after, 20)),
    before = ymd(text(a.before, 20)),
    newer = text(a.newer_than, 6);
  if (after) parts.push(`after:${after}`);
  if (before) parts.push(`before:${before}`);
  if (/^\d{1,3}[dmy]$/i.test(newer)) parts.push(`newer_than:${newer.toLowerCase()}`);
  if (a.has_attachment === true || a.has_attachment === "true") parts.push("has:attachment");
  if (a.unread === true || a.unread === "true") parts.push("is:unread");
  if (a.starred === true || a.starred === "true") parts.push("is:starred");
  const place = text(a.place, 20).toLowerCase();
  if (PLACES.includes(place)) parts.push(`in:${place}`);
  if (raw) parts.push(raw);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** The conversations a search finds in the accounts, newest first: what Mail's list shows for it (GET /api/mail). */
export async function listFor(query: string, from: string[]) {
  const got = await Promise.all(from.map((e) => listThreads(e, { query, max: 25 })));
  return {
    threads: got.flatMap((g) => g.threads).sort((a, b) => b.date.localeCompare(a.date)),
    more: got.some((g) => !!g.next),
  };
}
export const itemOf = (t: Thread): DeskItem => ({
  account: t.account,
  id: t.id,
  from: t.from,
  subject: t.subject,
  date: t.date,
  ...(t.unread ? { unread: true } : {}),
});
/** What a tool searched last, for "the second one" when Mail isn't open in any window. */
export const found: { last: { query: string; items: (DeskItem & { snippet?: string })[] } } = {
  last: { query: "", items: [] },
};
/** The list "the second one" counts in: what Mail shows (it may have been searched by hand since), else what was found. */
export const shownList = (): DeskItem[] =>
  deskPages() && deskState().at && deskState().items.length ? deskState().items : found.last.items;
export const line = (t: DeskItem & { snippet?: string }, i: number) =>
  `${i + 1}. ${t.from} · ${when(t.date)} · ${t.subject}${t.snippet ? ` · ${t.snippet.replace(/\s+/g, " ").slice(0, 110)}` : ""}${t.unread ? " · unread" : ""}`;
