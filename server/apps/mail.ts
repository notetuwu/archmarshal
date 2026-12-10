// Mail in the chat: finding and reading emails in the Gmail accounts connected in Settings → Accounts (google.ts),
// and drafting one. Nothing here sends or changes mail: a draft is a card whose button opens it in the portal's own
// Mail view (src/MailView.tsx), where the person sends it. Mail is private in a way a trip isn't, so the tools are only offered to models that run on
// this computer, unless Settings says models over the internet may read it too.
import type { Provider } from "../../shared/types";
import { gmailAccounts, readMail, searchMail } from "../google";
import { readSettings } from "../store";
import type { LiveApp, LiveTool } from "./app";

const text = (v: unknown, max = 300) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const live = () => gmailAccounts().filter((a) => !a.expired).map((a) => a.email);
/** The account they mean: the one named, else the only one; with several and none named, all of them are searched. */
function accounts(said: unknown): string[] {
  const all = live(), q = text(said).toLowerCase();
  if (!all.length) throw new Error("No Gmail account is connected. The user can connect one in Settings → Accounts.");
  const hit = q ? all.filter((e) => e.toLowerCase().includes(q)) : all;
  if (!hit.length) throw new Error(`"${q}" isn't a connected account. Connected: ${all.join(", ")}.`);
  return hit;
}
const day = (iso: string) => iso.slice(0, 10);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A date as a mailbox shows it: "12 Nov", with the year when it isn't this one. */
function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}

const search: LiveTool = {
  name: "mail_search",
  label: "Searching your mail",
  hidden: false,
  description: "Searches the user's Gmail (read-only) and lists what it finds, newest first: subject, sender, date, a snippet and an id. Shown to the user as a card. Gmail's search words work in the query: from:, to:, subject:, has:attachment, filename:pdf, is:unread, newer_than:3m, older_than:1y, before:2026/12/01, quoted phrases. Use it to find booking confirmations, invoices, receipts or any email they ask about; then read one with mail_read.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string", description: "What to look for, in Gmail's search syntax. Empty: the inbox's newest." },
      account: { type: "string", description: "Which account (part of its address). Leave out for all connected accounts." },
      max: { type: "integer", description: "How many at most per account (default 8, at most 20)." },
    },
  },
  async run(args, ctx) {
    const query = text(args.query), max = Math.min(20, Math.max(1, Math.round(Number(args.max) || 8)));
    ctx.status(query ? `Looking for ${query}…` : "Looking at the inbox…");
    const mails = (await Promise.all(accounts(args.account).map((a) => searchMail(a, query, max)))).flat().sort((a, b) => b.date.localeCompare(a.date));
    if (!mails.length) return { text: `Nothing in the mail matches ${query ? `"${query}"` : "that"}. Try other words (a sender, a shorter phrase, a wider time).` };
    const several = new Set(mails.map((m) => m.account)).size > 1, unread = mails.filter((m) => m.unread).length;
    return {
      card: {
        kicker: query ? "Search" : "Inbox", title: `${mails.length} email${mails.length === 1 ? "" : "s"}`, text: [query ? `for ${query}` : "the newest", unread ? `${unread} unread` : ""].filter(Boolean).join(" · "),
        rows: mails.map((m) => ({
          avatar: m.from, title: m.from, ...(m.unread ? {} : { quiet: true }), right: when(m.date), sub: m.subject, lines: [m.snippet],
          chips: [...(m.unread ? [{ text: "unread", tone: "ok" as const }] : []), ...(m.attachment ? [{ text: "attachment" }] : []), ...(several ? [{ text: m.account }] : [])],
          actions: [{ label: "Open", do: "open" as const, target: { account: m.account, id: m.id } }, { label: "Ask about it", do: "ask" as const, focus: { label: m.subject.slice(0, 80), value: { account: m.account, id: m.id } } }],
        })),
        rowsShown: 6,
      },
      text: `Found ${mails.length} email${mails.length === 1 ? "" : "s"} (shown to the user as a list; don't repeat it, say which one answers their question or read it with mail_read):\n${mails.map((m) => `${m.id} | ${m.account} | ${day(m.date)} | ${m.from} | ${m.subject} | ${m.snippet.slice(0, 140)}${m.unread ? " | unread" : ""}${m.attachment ? " | has attachments" : ""}`).join("\n")}`,
    };
  },
};

const read: LiveTool = {
  name: "mail_read",
  label: "Reading an email",
  hidden: false,
  description: "Reads one email in full (its text and the names of its attachments), by the id and account from mail_search. Shown to the user as a card. Use it to answer from an email's contents: a booking's dates and address, an invoice's amount, a confirmation number. When the user picked an email to talk about, leave the id out: that one is read.",
  parameters: {
    type: "object",
    properties: { id: { type: "string", description: "The email's id from mail_search. Leave out for the email the user picked." }, account: { type: "string", description: "The account it's in, from mail_search." } },
  },
  async run(args, ctx) {
    // (The email pinned with "Ask about it" is the one meant when none is named.)
    const picked = ctx.focus as { account?: string; id?: string } | undefined;
    const id = text(args.id, 60) || text(picked?.id, 60);
    if (!id) throw new Error("Which email? Give the id from mail_search.");
    let last: unknown;
    // (The model may leave the account out: with several, each is tried.)
    for (const a of accounts(args.account || (text(args.id) ? "" : picked?.account))) {
      try {
        const mail = await readMail(a, id);
        return {
          card: {
            kicker: mail.account, avatar: mail.name, title: mail.subject, text: [mail.name, mail.address !== mail.name ? mail.address : "", when(mail.date)].filter(Boolean).join(" · "),
            chips: mail.attachments.map((x) => ({ text: x })), body: mail.text.slice(0, 6000),
            actions: [{ label: "Open in Mail", do: "open", target: { account: mail.account, id: mail.id } }],
          },
          text: `The email (shown to the user as a card; answer from it, don't paste it):\nFrom: ${mail.from}\nTo: ${mail.to}\nDate: ${mail.date}\nSubject: ${mail.subject}${mail.attachments.length ? `\nAttachments: ${mail.attachments.join(", ")}` : ""}\n\n${mail.text.slice(0, 12_000)}`,
        };
      } catch (e) { last = e; }
    }
    throw last instanceof Error ? last : new Error("That email couldn't be read.");
  },
};

const draft: LiveTool = {
  name: "mail_draft",
  label: "Drafting an email",
  hidden: false,
  description: "Drafts an email for the user: a new one, or a reply to an email found with mail_search. It is NOT sent: the draft is shown as a card, and the user opens it in Mail to change and send it themselves. Use it whenever they ask to write, answer or send an email. Write the full text as the user, in the language of the email being answered (or of their request); never invent facts, and put what only they know in [square brackets].",
  parameters: {
    type: "object",
    properties: {
      to: { type: "string", description: "Who it's for: one or more addresses, separated by commas. For a reply, leave out: it goes to the sender." },
      subject: { type: "string", description: "The subject. For a reply, leave out." },
      body: { type: "string", description: "The email's whole text, plain (no Markdown), with greeting and closing." },
      reply_to: { type: "string", description: "The id (from mail_search) of the email this answers. Leave out for a new email, or to answer the email the user picked." },
      account: { type: "string", description: "The account to send from (part of its address). Leave out for a reply, or with only one account." },
    },
    required: ["body"],
  },
  async run(args, ctx) {
    const body = text(args.body, 20_000);
    if (!body) throw new Error("Give the email's text as `body`.");
    const picked = ctx.focus as { account?: string; id?: string } | undefined;
    const replyId = text(args.reply_to, 60) || (!text(args.to) && picked?.id ? text(picked.id, 60) : "");
    let from = accounts(args.account || (replyId && !text(args.reply_to) ? picked?.account : ""))[0], to = text(args.to, 1000), subject = text(args.subject, 300), origin: Awaited<ReturnType<typeof readMail>> | null = null;
    if (replyId) {
      let last: unknown;
      for (const a of accounts(args.account)) { try { origin = await readMail(a, replyId); from = a; break; } catch (e) { last = e; } }
      if (!origin) throw last instanceof Error ? last : new Error("The email to answer couldn't be read. Check the id (from mail_search).");
      // (Answering one's own email goes on to whoever it was sent to.)
      to ||= origin.mine ? origin.to : origin.replyTo || origin.from;
      subject ||= /^re:/i.test(origin.subject) ? origin.subject : `Re: ${origin.subject}`;
    }
    if (!to) throw new Error("Who is it for? Give `to`, or `reply_to` with the id of the email it answers.");
    return {
      card: {
        kicker: origin ? "Draft reply" : "Draft", avatar: to.split(",")[0].replace(/<[^>]*>|"/g, "").trim() || to, title: subject || "(no subject)", text: `to ${to} · from ${from}`,
        body, note: "Not sent. Open it to change and send it.",
        actions: [{ label: "Open the draft", primary: true, do: "open", target: { compose: { account: from, to, subject, text: body, ...(origin ? { reply: origin.id, thread: origin.threadId } : {}) } } }],
      },
      text: `The draft is shown to the user as a card with a button that opens it in Mail, where they can change and send it. It has NOT been sent, and you can't send it: say so in a few words, and don't repeat the text.`,
    };
  },
};

/** Mail as it stands: usable once a Gmail account is connected. */
export function mailApp(): LiveApp {
  const on = live().length > 0;
  return {
    id: "mail", name: "Mail", description: "Your connected Gmail accounts: the chat finds and reads emails and drafts new ones; you read, organise and send them under Mail.", icon: "mail", builtIn: true, url: "", page: "", version: "",
    guide: "Mail: mail_search finds emails in the user's Gmail (bookings, invoices, receipts, anything they ask about); mail_read reads one; mail_draft writes an email or a reply for the user to check and send themselves. You can't send, delete or change mail.",
    enabled: on, running: on, problem: on ? "" : "no Gmail account connected (Settings → Accounts)", wants: [], restart: false, examples: [], grants: { models: false, gmail: false, drive: false, cloud: false },
    // Only for models on this computer, unless the person allowed the others (Settings → Accounts).
    offeredTo: (p: Provider) => p.local || readSettings().mail.cloud,
    tools: [search, read, draft],
  };
}
