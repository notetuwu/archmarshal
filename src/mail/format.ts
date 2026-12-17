// Small words of Mail: a date as a mailbox shows it, a file's size, an address out of "Name <address>", Re:/Fwd:,
// and the focus of the chat beside Mail.
import type { Focus } from "../../shared/types";
import { formatNumber, formatWhen } from "../i18n/format";
import type { Full } from "./types";

/** As a mailbox shows it: the time for today's, the date for older ones. */
export function when(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : formatWhen(d);
}
export const size = (n: number) =>
  n > 1e6
    ? formatNumber(n / 1e6, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 })
    : n > 1e3
      ? formatNumber(Math.round(n / 1e3), { style: "unit", unit: "kilobyte" })
      : n
        ? formatNumber(n, { style: "unit", unit: "byte" })
        : "";
export const address = (s: string) => (s.match(/<([^>]+)>/)?.[1] || s).trim().toLowerCase();
export const re = (subject: string, mark: string) =>
  new RegExp(`^${mark}:`, "i").test(subject) ? subject : `${mark}: ${subject}`;

/** The focus of the chat: the conversation open, if any. */
export const focusOf = (t: Full | null): Focus | null =>
  t ? { app: "mail", label: t.subject.slice(0, 80), value: { account: t.account, id: t.messages.at(-1)!.id } } : null;
