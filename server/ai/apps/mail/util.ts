// What Mail's tools share: the accounts, dates and counts as they're said, the email being written as the window
// shows it, and one conversation as the model reads it.
import type { DeskCompose } from "../../../shared/mail-desk";
import { gmailAccounts, readThread } from "../../google";
import { deskCommand, deskState } from "../../mail-desk";
import type { OwnContext } from "../../own/tools";

/** What a tool gets from the app (app.ts): the turn's own context, and whether to bring Mail to the front. */
export interface MailHelp {
  own: (rc: { chat: string; signal?: AbortSignal }) => OwnContext;
  shown: (front: boolean) => { open?: { desk: boolean } };
}
export const text = (v: unknown, max = 300) =>
  typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "";
export const live = () =>
  gmailAccounts()
    .filter((a) => !a.expired)
    .map((a) => a.email);
export const writable = () =>
  gmailAccounts()
    .filter((a) => !a.expired && !a.readOnly)
    .map((a) => a.email);
/** The account they mean: the one named, else the only one; with several and none named, all of them are searched. */
export function accounts(said: unknown): string[] {
  const all = live(),
    q = text(said).toLowerCase();
  if (!all.length) throw new Error("No Gmail account is connected. The user can connect one in Settings → Accounts.");
  const hit = q ? all.filter((e) => e.toLowerCase().includes(q)) : all;
  if (!hit.length) throw new Error(`"${q}" isn't a connected account. Connected: ${all.join(", ")}.`);
  return hit;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A date as a mailbox shows it: "12 Nov", with the year when it isn't this one. */
export function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}
export const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** What the email being written looks like now (read from the window, so what the person typed counts). */
export async function composeNow(front = false): Promise<DeskCompose | null> {
  // (No window has Mail loaded: there's no compose window to ask.)
  if (!deskState().at) return null;
  const ack = await deskCommand({ do: "report" }, front, 3000);
  return ack?.compose ?? null;
}
export const composeText = (c: DeskCompose) =>
  [
    `From: ${c.account}`,
    `To: ${c.to || "(nobody yet)"}`,
    ...(c.cc ? [`Cc: ${c.cc}`] : []),
    ...(c.bcc ? [`Bcc: ${c.bcc}`] : []),
    `Subject: ${c.subject || "(none)"}`,
    ...(c.files.length ? [`Attached: ${c.files.join(", ")}`] : []),
    "",
    c.body || "(no text yet)",
  ].join("\n");
/** The email being written as each chat's model was last shown it: a field that's different in the window now was
 *  changed by the person since, and the model's change of it (made without seeing theirs) isn't written over it. */
export const seen = new Map<string, DeskCompose>();
export const NOT_OPEN = "No email is being written: open the compose window with mail_write first.";
export const NO_PAGE = "No window has Mail loaded right now, so nothing could be shown.";

/** One conversation as the model reads it: who, when, and the newest email's text. */
export async function conversation(account: string, id: string, max: number) {
  const t = await readThread(account, id),
    m = t.messages.at(-1)!;
  const head = `"${t.subject}" from ${m.mine ? "the user" : m.from}, ${when(m.date)}${
    t.messages.length > 1
      ? ` (the newest of ${plural(t.messages.length, "email")} in this conversation; before it: ${t.messages
          .slice(0, -1)
          .map((x) => `${x.mine ? "the user" : x.name} on ${when(x.date)}`)
          .join(", ")})`
      : ""
  }`;
  return {
    t,
    m,
    head,
    body: `To: ${m.to}${m.attachments.length ? `\nAttachments: ${m.attachments.join(", ")}` : ""}\n\n${m.text.slice(0, max)}`,
  };
}
