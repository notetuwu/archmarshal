// Mail in the chat: the Gmail accounts connected in Settings → Accounts (google.ts), driven the way the person would
// drive the Mail page (src/MailView.tsx), by voice or in a typed chat. The tools find mail and show it in Mail (the
// list filtered, the search in Mail's search field), open one email in the reading view, go back to the list, open the
// compose window and fill it in while the person watches (and types into it themselves), read the draft back, and send
// it or archive and delete, which is always asked first (a mark as read or a star on a few is done at once): in a chat with the asking card (Deny, Allow), in conversation
// mode aloud, confirmed only by the person's next message (server/own/tools.ts askFirst and change_confirm).
//
// The page is told through Mail's desk (server/mail-desk.ts): it does what it's told and says what it shows. Before a
// tool changes the email being written it reads the window as it is, and a field the person changed since is left as
// they wrote it. With no window open, a search still answers, and an email to write becomes a card that opens it.
//
// Mail is private in a way a trip isn't: the tools are only offered to models that run on this computer, unless
// Settings says models over the internet may read it too.
import type { Card } from "../../shared/protocol";
import type { DeskCompose, DeskItem, Fill } from "../../shared/mail-desk";
import type { Provider } from "../../shared/types";
import { type Thread, gmailAccounts, listThreads, moveThread, readThread } from "../google";
import { deskCommand, deskPages, deskState } from "../mail-desk";
import { type Kind, type OwnContext, type Proposal, askFirst, OwnRefused } from "../own/tools";
import { turnByPerson } from "../runs";
import { readSettings } from "../store";
import type { LiveApp, LiveTool, RunContext } from "./app";

const text = (v: unknown, max = 300) =>
  typeof v === "string" ? v.trim().slice(0, max) : typeof v === "number" ? String(v) : "";
const live = () =>
  gmailAccounts()
    .filter((a) => !a.expired)
    .map((a) => a.email);
const writable = () =>
  gmailAccounts()
    .filter((a) => !a.expired && !a.readOnly)
    .map((a) => a.email);
/** The account they mean: the one named, else the only one; with several and none named, all of them are searched. */
function accounts(said: unknown): string[] {
  const all = live(),
    q = text(said).toLowerCase();
  if (!all.length) throw new Error("No Gmail account is connected. The user can connect one in Settings → Accounts.");
  const hit = q ? all.filter((e) => e.toLowerCase().includes(q)) : all;
  if (!hit.length) throw new Error(`"${q}" isn't a connected account. Connected: ${all.join(", ")}.`);
  return hit;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A date as a mailbox shows it: "12 Nov", with the year when it isn't this one. */
function when(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date().getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}
const words = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// ---- The search, from what the person described ----------------------------------------------------------------------

/** A value as Gmail's search takes it after a word like from: (several words in quotes). */
const term = (v: string) => (/[\s()]/.test(v) ? `"${v.replace(/"/g, "")}"` : v);
const ymd = (v: string) => {
  const m = v.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  return m ? `${m[1]}/${m[2].padStart(2, "0")}/${m[3].padStart(2, "0")}` : "";
};
const PLACES = ["inbox", "sent", "drafts", "starred", "spam", "trash", "anywhere"];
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
async function listFor(query: string, from: string[]) {
  const got = await Promise.all(from.map((e) => listThreads(e, { query, max: 25 })));
  return {
    threads: got.flatMap((g) => g.threads).sort((a, b) => b.date.localeCompare(a.date)),
    more: got.some((g) => !!g.next),
  };
}
const itemOf = (t: Thread): DeskItem => ({
  account: t.account,
  id: t.id,
  from: t.from,
  subject: t.subject,
  date: t.date,
  ...(t.unread ? { unread: true } : {}),
});
/** What a tool searched last, for "the second one" when Mail isn't open in any window. */
let lastFound: { query: string; items: (DeskItem & { snippet?: string })[] } = { query: "", items: [] };
/** The list "the second one" counts in: what Mail shows (it may have been searched by hand since), else what was found. */
const shownList = (): DeskItem[] =>
  deskPages() && deskState().at && deskState().items.length ? deskState().items : lastFound.items;
const line = (t: DeskItem & { snippet?: string }, i: number) =>
  `${i + 1}. ${t.from} · ${when(t.date)} · ${t.subject}${t.snippet ? ` · ${t.snippet.replace(/\s+/g, " ").slice(0, 110)}` : ""}${t.unread ? " · unread" : ""}`;

/** The conversation meant: by its number in the list shown, "next"/"previous" from the one open, its id, the one the
 *  person picked to ask about, or the one open in Mail. */
async function pick(
  which: unknown,
  account: unknown,
  ctx: RunContext,
): Promise<{ account: string; id: string; at: number; of: number }> {
  const said = text(which, 60).toLowerCase(),
    list = shownList(),
    open = deskState().open;
  const at = (i: number) => {
    if (!list[i])
      throw new OwnRefused(
        list.length
          ? `There's no number ${i + 1}: the list has ${list.length}. Name one from 1 to ${list.length}.`
          : "Nothing is listed yet: search first with mail_search.",
      );
    return { account: list[i].account, id: list[i].id, at: i + 1, of: list.length };
  };
  const ordinal = [
    "first",
    "second",
    "third",
    "fourth",
    "fifth",
    "sixth",
    "seventh",
    "eighth",
    "ninth",
    "tenth",
  ].indexOf(said.replace(/\s*(one|email|mail)$/, ""));
  if (/^\d{1,2}$/.test(said)) return at(Number(said) - 1);
  if (ordinal >= 0) return at(ordinal);
  if (said === "last" || said === "oldest") return at(list.length - 1);
  if (said === "newest" || said === "latest" || said === "top") return at(0);
  if (said === "next" || said === "previous" || said === "prev" || said === "back") {
    const now = open ? list.findIndex((t) => t.id === open.id && t.account === open.account) : -1;
    if (now < 0) return at(0);
    const to = said === "next" ? now + 1 : now - 1;
    if (to < 0 || to >= list.length)
      throw new OwnRefused(`That was the ${to < 0 ? "first" : "last"} in the list (${now + 1} of ${list.length}).`);
    return at(to);
  }
  if (said && /^[\w-]{6,40}$/.test(said)) {
    const hit = list.find((t) => t.id === said);
    if (hit) return at(list.indexOf(hit));
    // (An id from an earlier answer: the conversation, or the conversation an email is in.)
    for (const a of accounts(account)) {
      try {
        const t = await readThread(a, said, true);
        return { account: a, id: t.id, at: 0, of: list.length };
      } catch {
        /* not in this one */
      }
      try {
        const t = await readThread(a, said);
        return { account: a, id: t.id, at: 0, of: list.length };
      } catch {
        /* nor so */
      }
    }
    throw new OwnRefused(`There's no email ${said}. Give its number in the list instead.`);
  }
  const picked = ctx.focus as { account?: string; id?: string } | undefined;
  if (!said && picked?.account && picked.id) {
    const t = await readThread(picked.account, picked.id, true);
    return { account: picked.account, id: t.id, at: 0, of: list.length };
  }
  if (!said && open) {
    const i = list.findIndex((t) => t.id === open.id && t.account === open.account);
    return { account: open.account, id: open.id, at: i + 1, of: list.length };
  }
  throw new OwnRefused(
    said
      ? `"${said}" isn't one I can find: give its number in the list (1 to ${list.length}).`
      : "Which email? Give its number in the list shown (mail_search first).",
  );
}

// ---- The tools ---------------------------------------------------------------------------------------------------------

/** What the email being written looks like now (read from the window, so what the person typed counts). */
async function composeNow(front = false): Promise<DeskCompose | null> {
  // (No window has Mail loaded: there's no compose window to ask.)
  if (!deskState().at) return null;
  const ack = await deskCommand({ do: "report" }, front, 3000);
  return ack?.compose ?? null;
}
const composeText = (c: DeskCompose) =>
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
const seen = new Map<string, DeskCompose>();
const NOT_OPEN = "No email is being written: open the compose window with mail_write first.";
const NO_PAGE = "No window has Mail loaded right now, so nothing could be shown.";

export function mailApp(kind: Kind = "chat"): LiveApp {
  const on = live().length > 0;
  /** The turn is the person's own message: Mail comes to the front for what a tool shows. */
  const own = (rc: { chat: string; signal?: AbortSignal }): OwnContext => ({
    chatId: rc.chat,
    kind,
    byPerson: turnByPerson(rc.chat),
    ...(rc.signal ? { signal: rc.signal } : {}),
  });
  const shown = (front: boolean) => (front ? { open: { desk: true } } : {});

  const search: LiveTool = {
    name: "mail_search",
    label: "Looking through your mail",
    saying: "Looking through your mail.",
    hidden: false,
    description:
      'Finds emails in the user\'s Gmail and SHOWS them in Mail: its list filtered to them, with the search in Mail\'s search field so the user sees what was looked for and can change it. Fill in what the user described: a sender (from: a name, a word of the address, or a company), words in it, a year or a period, an attachment, unread. From a description ("the hotel confirmation for December"), use two to four telling words, never the whole description (Gmail needs every word to be there); the email may be in German or English, so give both with OR ((rechnung OR invoice)). If it finds nothing or too much, search again, wider or narrower, before answering. Answers with a short numbered list (newest first, at most 10, and how many more): refer to them by that number ("the second one") with mail_open. Say in a sentence how many there are and what the newest is; don\'t read the list out.',
    parameters: {
      type: "object",
      properties: {
        from: {
          type: "string",
          description: 'The sender: a name, a company, or part of the address ("steam", "anna").',
        },
        to: { type: "string", description: "Who it was sent to (for mail the user sent)." },
        words: {
          type: "string",
          description:
            'Words that are in it, plainly ("warframe"); several words must all be there. (a OR b) for either.',
        },
        subject: { type: "string", description: "Words in the subject." },
        year: { type: "integer", description: 'Only that year ("from this year": the current year).' },
        after: { type: "string", description: "From this day on, YYYY-MM-DD." },
        before: { type: "string", description: "Before this day, YYYY-MM-DD." },
        newer_than: { type: "string", description: "No older than: 7d, 3m, 1y." },
        has_attachment: { type: "boolean", description: "Only emails with files attached." },
        unread: { type: "boolean", description: "Only unread ones." },
        starred: { type: "boolean", description: "Only starred ones." },
        place: {
          type: "string",
          enum: PLACES,
          description: "Where to look (leave out for everything but spam and the bin).",
        },
        query: {
          type: "string",
          description: "Anything else, in Gmail's own search words (filename:pdf, -from:x, label:receipts).",
        },
        account: { type: "string", description: "Which account (part of its address). Leave out for all." },
      },
    },
    async run(args, ctx) {
      const q = mailQuery(args);
      if (!q) throw new OwnRefused("Say what to look for: a sender, words, a period (or all of them).");
      const front = own(ctx).byPerson;
      ctx.status(`Looking for ${q}…`);
      const from = accounts(args.account),
        { threads, more } = await listFor(q, from);
      lastFound = { query: q, items: threads.map((t) => ({ ...itemOf(t), snippet: t.snippet })) };
      const ack = await deskCommand({ do: "search", q }, front);
      const top = lastFound.items.slice(0, 10),
        rest = threads.length - top.length;
      const where = ack ? `Shown in Mail, with "${q}" in its search field` : `${NO_PAGE} The search was "${q}"`;
      if (!threads.length)
        return {
          text: `${where}: nothing matches. Try fewer or other words (the sender alone, a wider period).`,
          ...shown(front),
        };
      const card: Card = {
        kicker: "Search",
        title: plural(threads.length, "conversation") + (more ? " or more" : ""),
        text: `for ${q}`,
        rows: top.map((t) => ({
          avatar: t.from,
          title: t.from,
          ...(t.unread ? {} : { quiet: true }),
          right: when(t.date),
          sub: t.subject,
          lines: t.snippet ? [t.snippet] : [],
          actions: [{ label: "Open", do: "open" as const, target: { account: t.account, id: t.id } }],
        })),
        rowsShown: 5,
      };
      return {
        card,
        ...shown(front),
        text: `${where}: ${plural(threads.length, "conversation")}${more ? " (and more further back)" : ""}, newest first. The user sees the list; say how many and what the newest is, don't read them all out. Refer to one by its number with mail_open.\n${top.map(line).join("\n")}${rest > 0 ? `\n…and ${rest} more.` : ""}`,
      };
    },
  };

  /** One conversation as the model reads it: who, when, and the newest email's text. */
  async function conversation(account: string, id: string, max: number) {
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

  const open: LiveTool = {
    name: "mail_open",
    label: "Opening an email",
    saying: "Opening it.",
    hidden: false,
    description:
      'Opens one conversation in Mail\'s reading view, where the user reads it, and gives you its text. `which` is its number in the list shown ("2" for the second one), "next" or "previous" (from the one open), or an id. Leave it out for the one the user picked to ask about, or the one open. Say who it\'s from and what it\'s about in a sentence or two; read it out only if asked.',
    parameters: {
      type: "object",
      properties: {
        which: {
          type: "string",
          description: 'Its number in the list ("2"), "next", "previous", "first", "last", or an id.',
        },
        account: { type: "string", description: "The account, for an id from another account." },
      },
    },
    async run(args, ctx) {
      const front = own(ctx).byPerson,
        p = await pick(args.which, args.account, ctx);
      const c = await conversation(p.account, p.id, 3000);
      const ack = await deskCommand({ do: "open", account: p.account, thread: p.id }, front);
      return {
        ...shown(front),
        text: `${ack ? "Open in Mail" : `${NO_PAGE} Read`}${p.at ? ` (${p.at} of ${p.of})` : ""}: ${c.head}.\n${c.body}`,
      };
    },
  };

  const read: LiveTool = {
    name: "mail_read",
    label: "Reading an email",
    saying: "Reading it.",
    hidden: false,
    description:
      "Reads one email in full without showing it anywhere (its text and the names of its attachments), to answer from it: a booking's dates, an invoice's amount, a confirmation number. `which` as for mail_open; leave it out for the one the user picked or the one open. Shown to the user as a card.",
    parameters: {
      type: "object",
      properties: {
        which: { type: "string", description: 'Its number in the list ("2"), or an id.' },
        account: { type: "string", description: "The account, for an id from another account." },
      },
    },
    async run(args, ctx) {
      const p = await pick(args.which, args.account, ctx),
        c = await conversation(p.account, p.id, 12_000);
      return {
        card: {
          kicker: c.t.account,
          avatar: c.m.name,
          title: c.t.subject,
          text: [c.m.name, c.m.address !== c.m.name ? c.m.address : "", when(c.m.date)].filter(Boolean).join(" · "),
          chips: c.m.attachments.map((x) => ({ text: x })),
          body: c.m.text.slice(0, 6000),
          actions: [{ label: "Open in Mail", do: "open", target: { account: c.t.account, id: c.m.id } }],
        },
        text: `The email (shown to the user as a card; answer from it, don't paste it): ${c.head}.\n${c.body}`,
      };
    },
  };

  const back: LiveTool = {
    name: "mail_back",
    label: "Back to the list",
    saying: "Back to the list.",
    hidden: false,
    description: "Closes the email being read in Mail, back to the list (the search stays).",
    parameters: { type: "object", properties: {} },
    async run(_args, ctx) {
      const front = own(ctx).byPerson,
        ack = await deskCommand({ do: "list" }, front);
      const s = deskState();
      return {
        ...shown(front),
        text: ack
          ? `Back at the list in Mail${s.query ? `, still searching "${s.query}"` : ` (${s.place})`}.`
          : NO_PAGE,
      };
    },
  };

  const write: LiveTool = {
    name: "mail_write",
    label: "Opening a new email",
    saying: "Opening a new email.",
    hidden: false,
    description:
      "Opens Mail's compose window for a new email, a reply or a forward, filled with what you give (all optional: the user may want to say what goes in bit by bit). The user sees it and can type into it too; it is NOT sent. Then change it with mail_fill as they tell you, read it back with mail_read_draft, and send it only with mail_send. Write as the user, in the language of the email being answered or of their request; never invent facts; put what only they know in [square brackets]. If they didn't say what to write, ask them what it should say.",
    parameters: {
      type: "object",
      properties: {
        kind: {
          type: "string",
          enum: ["new", "reply", "reply_all", "forward"],
          description: "A new email (default), or a reply to / forward of an email.",
        },
        which: {
          type: "string",
          description:
            "For a reply or forward: the email's number in the list, or an id. Leave out for the one open or picked.",
        },
        to: {
          type: "string",
          description: 'Addresses, separated by commas ("Anna <anna@example.org>"). For a reply: leave out.',
        },
        cc: { type: "string", description: "Copied to." },
        subject: { type: "string", description: "The subject. For a reply or forward: leave out." },
        body: {
          type: "string",
          description: "The text, plain (no Markdown), with greeting and closing. Leave out to start empty.",
        },
        account: {
          type: "string",
          description: "The account to send from (part of its address), for a new email with several accounts.",
        },
      },
    },
    async run(args, ctx) {
      const front = own(ctx).byPerson,
        how = text(args.kind, 20) || "new";
      const senders = writable();
      if (!senders.length)
        throw new OwnRefused(
          "The connected accounts can only be read: the user connects one again in Settings → Accounts to write mail.",
        );
      // (An email already being written stays: what the person typed there is never thrown away.)
      const now = deskPages() ? await composeNow() : null;
      if (now && (now.to.trim() || now.subject.trim() || now.body.trim()))
        throw new OwnRefused(
          `An email is being written already (to ${now.to || "nobody yet"}, subject "${now.subject}"). Change it with mail_fill, or the user sends or closes it first.`,
        );
      const draft: Record<string, unknown> = {
        account: senders.find((e) => e.includes(text(args.account).toLowerCase())) || senders[0],
        to: text(args.to, 1000),
        cc: text(args.cc, 1000),
        subject: text(args.subject, 300),
        text: text(args.body, 20_000),
      };
      let opened: { account: string; thread: string } | undefined;
      if (how !== "new") {
        const p = await pick(args.which, args.account, ctx),
          t = await readThread(p.account, p.id),
          m = [...t.messages].reverse().find((x) => !x.draft) || t.messages.at(-1)!;
        if (!senders.includes(t.account))
          throw new OwnRefused(
            `${t.account} can only be read: the user connects it again in Settings → Accounts to answer from it.`,
          );
        const me = t.account.toLowerCase(),
          addr = (s: string) => (s.match(/<([^>]+)>/)?.[1] || s).trim().toLowerCase(),
          back = m.mine ? m.to : m.replyTo || m.from;
        const mark = (subject: string, w: string) =>
          new RegExp(`^${w}:`, "i").test(subject) ? subject : `${w}: ${subject}`;
        Object.assign(draft, { account: t.account, thread: t.id });
        if (how === "forward")
          Object.assign(draft, {
            subject: mark(m.subject, "Fwd"),
            forward: m.id,
            ...(m.files.length ? { carry: { id: m.id, files: m.files } } : {}),
          });
        else {
          const others =
            how === "reply_all"
              ? [...(m.mine ? [] : m.to.split(",")), ...m.cc.split(",")]
                  .map((s) => s.trim())
                  .filter((s) => s && addr(s) !== me && addr(s) !== addr(back))
              : [];
          Object.assign(draft, {
            to: back,
            cc: [others.join(", "), text(args.cc, 1000)].filter(Boolean).join(", "),
            subject: mark(m.subject, "Re"),
            reply: m.id,
            quote: true,
          });
        }
        opened = { account: t.account, thread: t.id };
      }
      const ack = await deskCommand({ do: "compose", draft, ...(opened ? { open: opened } : {}) }, front, 6000);
      const label = how === "forward" ? "forward" : how.startsWith("reply") ? "reply" : "new email";
      if (!ack?.compose) {
        // (No window to show it in: a card whose button opens it in Mail, as before.)
        const to = String(draft.to || "");
        return {
          card: {
            kicker: how === "new" ? "Draft" : `Draft ${label}`,
            avatar:
              to
                .split(",")[0]
                .replace(/<[^>]*>|"/g, "")
                .trim() || "?",
            title: String(draft.subject || "(no subject)"),
            text: `to ${to || "nobody yet"} · from ${draft.account}`,
            body: String(draft.text || ""),
            note: "Not sent. Open it to change and send it.",
            actions: [{ label: "Open the draft", primary: true, do: "open", target: { compose: draft } }],
          },
          text: `${NO_PAGE} The draft is shown as a card with a button that opens it in Mail. It has NOT been sent; say so in a few words.`,
        };
      }
      seen.set(ctx.chat, ack.compose);
      return {
        ...shown(front),
        text: `The compose window for a ${label} is open in Mail, not sent. The user can type into it too. It holds now:\n${composeText(ack.compose)}\n\nChange it with mail_fill as they tell you; send only with mail_send.`,
      };
    },
  };

  const fill: LiveTool = {
    name: "mail_fill",
    label: "Writing the email",
    saying: "Writing that in.",
    hidden: false,
    description:
      "Changes the email being written in Mail's compose window, which the user watches (and may type into too): set to, cc, bcc or the subject; set the whole text (`body`, e.g. a shorter or reworded version), add a paragraph under it (`add`), or change one passage (`replace_text` → `with_text`). Give only what changes. A field the user changed themselves since you last read it is left as they wrote it, and you're told: then write your change again with their words in it. Read the current text with mail_read_draft before rewriting it.",
    parameters: {
      type: "object",
      properties: {
        to: { type: "string", description: "All addresses it goes to (replaces what's there)." },
        cc: { type: "string", description: "All addresses copied (replaces what's there)." },
        bcc: { type: "string", description: "All blind copies (replaces what's there)." },
        subject: { type: "string", description: "The new subject." },
        body: {
          type: "string",
          description: "The whole new text, plain, with greeting and closing (replaces the text; the signature stays).",
        },
        add: { type: "string", description: "A paragraph to add at the end of the text." },
        replace_text: { type: "string", description: "A passage of the text, exactly as it is now, to change." },
        with_text: { type: "string", description: "What replaces that passage (empty: it's taken out)." },
      },
    },
    async run(args, ctx) {
      const front = own(ctx).byPerson,
        now = await composeNow();
      if (!now) throw new OwnRefused(deskPages() ? NOT_OPEN : `${NO_PAGE} ${NOT_OPEN}`);
      const set: Fill = {};
      for (const f of ["to", "cc", "bcc", "subject"] as const)
        if (typeof args[f] === "string") set[f] = text(args[f], f === "subject" ? 300 : 1000);
      if (typeof args.body === "string") set.body = String(args.body).replace(/\r\n/g, "\n").trim().slice(0, 20_000);
      if (typeof args.add === "string" && args.add.trim())
        set.add = String(args.add).replace(/\r\n/g, "\n").trim().slice(0, 10_000);
      if (typeof args.replace_text === "string" && args.replace_text)
        set.replace = {
          find: String(args.replace_text),
          with: typeof args.with_text === "string" ? String(args.with_text) : "",
        };
      if (!Object.keys(set).length)
        throw new OwnRefused("Give what changes: to, cc, bcc, subject, body, add, or replace_text with with_text.");
      // (What the model knew it as: what the person changed since stays theirs. A field it was never shown, and that
      // holds something, isn't written over unseen either.)
      const was = seen.get(ctx.chat);
      const base = Object.fromEntries(
        (["to", "cc", "bcc", "subject", "body"] as const)
          .filter((f) => set[f] !== undefined)
          .map((f) => [f, was ? was[f] : now[f].trim() ? "\u0000(not seen)" : now[f]]),
      );
      const ack = await deskCommand({ do: "fill", set, base }, front);
      if (!ack) throw new OwnRefused(`${NO_PAGE} ${NOT_OPEN}`);
      if (!ack.ok) throw new OwnRefused(ack.error || "The compose window didn't take that.");
      const c = ack.compose || now,
        kept = ack.kept || [];
      seen.set(ctx.chat, c);
      return {
        ...shown(front),
        text: `${ack.changed?.length ? `Changed: ${ack.changed.join(", ")}.` : "Nothing changed."}${kept.length ? ` Left as the user ${kept.includes("replace") ? "wrote it (the passage to change isn't in the text any more)" : "changed it themselves since you last saw it"}: ${kept.filter((k) => k !== "replace").join(", ") || "the text"}. Their version is below: if your change is still wanted, make it again on that, keeping what they wrote.` : ""} The email now:\n${composeText(c)}`,
      };
    },
  };

  const readDraft: LiveTool = {
    name: "mail_read_draft",
    label: "Reading the draft",
    saying: "Let me look at the draft.",
    hidden: false,
    description:
      "Reads the email being written in Mail's compose window as it is now, with what the user typed into it themselves: who it goes to, the subject and the text. Use it before rewriting the text, and to read it out when the user asks.",
    parameters: { type: "object", properties: {} },
    async run(_args, ctx) {
      const now = await composeNow();
      if (!now) throw new OwnRefused(deskPages() ? NOT_OPEN : `${NO_PAGE} ${NOT_OPEN}`);
      seen.set(ctx.chat, now);
      return { text: `The email being written (${plural(words(now.body), "word")}, not sent):\n${composeText(now)}` };
    },
  };

  /** Sending: what the window shows, and only once the person said yes to who it goes to and what it's about. */
  const sendIt = async (): Promise<Proposal | { text: string }> => {
    const now = await composeNow();
    if (!now) throw new OwnRefused(deskPages() ? NOT_OPEN : `${NO_PAGE} ${NOT_OPEN}`);
    if (!(now.to.trim() || now.cc.trim() || now.bcc.trim()))
      throw new OwnRefused("It has no address yet: ask the user who it's for and set `to` with mail_fill.");
    const gaps = /\[[^\]\n]{2,60}\]/.test(now.body);
    return {
      ask: `Send the email to ${now.to || now.cc || now.bcc}${now.cc && now.to ? `, cc ${now.cc}` : ""} with the subject "${now.subject || "(none)"}" (${plural(words(now.body), "word")}${now.files.length ? `, ${plural(now.files.length, "file")} attached` : ""})${gaps ? ", though its text still has [something in brackets] to fill in" : ""}?`,
      go: async () => {
        const ack = await deskCommand({ do: "send", expect: now }, false, 90_000);
        if (!ack)
          return {
            text: "The compose window didn't answer, so it may not have been sent. Tell the user to look at Mail and press Send there if it's still open.",
          };
        if (!ack.ok)
          return { text: `Not sent: ${ack.error || "the window didn't send it"}. Tell the user in a sentence.` };
        return { text: `Sent to ${now.to || now.cc || now.bcc}.` };
      },
    };
  };
  const send: LiveTool = {
    name: "mail_send",
    label: "Sending the email",
    saying: "Let me check it before it goes.",
    hidden: false,
    description:
      "Sends the email being written in Mail's compose window, exactly as the window shows it. The user is always asked first (who it goes to, the subject); it's only sent on their yes. Only when the user asked to send it.",
    parameters: { type: "object", properties: {} },
    async run(args, ctx) {
      // (In a chat the question is its card's: the compose window says so meanwhile, with the way to it.)
      const ask =
        ctx.ask &&
        (async (q: string) => {
          void deskCommand({ do: "asking", text: q, chat: ctx.chat }, false);
          try {
            return await ctx.ask!(q);
          } finally {
            void deskCommand({ do: "asking", text: "", chat: ctx.chat }, false);
          }
        });
      const r = await askFirst("mail_send", args, own(ctx), () => sendIt(), ask);
      return { text: r.text };
    },
  };

  const ACTIONS: Record<string, [string, string]> = {
    archive: ["Archive", "Archived"],
    trash: ["Move to the bin", "Moved to the bin"],
    read: ["Mark as read", "Marked as read"],
    unread: ["Mark as unread", "Marked as unread"],
    star: ["Star", "Starred"],
    unstar: ["Take the star off", "Took the star off"],
    inbox: ["Move to the inbox", "Moved to the inbox"],
  };
  const LIGHT = ["read", "unread", "star", "unstar"];
  const organize: LiveTool = {
    name: "mail_organize",
    label: "Organising mail",
    saying: "One moment.",
    hidden: false,
    description:
      "Archives, moves to the bin, marks as read or unread, stars or unstars conversations: the one open, or some of the list shown by their numbers. Marking as read or unread and starring up to five is done at once (it's put back the same way); archiving, the bin, moving to the inbox and anything on more than five ask the user first. Only when the user asked for it.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: Object.keys(ACTIONS), description: "What to do." },
        which: {
          type: "string",
          description: '"open" (default), numbers from the list ("1, 3"), or "all" for the whole list shown.',
        },
      },
      required: ["action"],
    },
    async run(args, ctx) {
      const action = text(args.action, 20);
      if (!ACTIONS[action]) throw new OwnRefused(`Say what to do: ${Object.keys(ACTIONS).join(", ")}.`);
      const r = await askFirst(
        "mail_organize",
        args,
        own(ctx),
        async (a) => {
          const said = text(a.which, 200).toLowerCase() || "open",
            list = shownList();
          let picked: DeskItem[];
          if (said === "open" || said === "this") {
            const o = deskState().open;
            if (!o) throw new OwnRefused("No conversation is open in Mail: name them by their numbers in the list.");
            picked = [
              list.find((t) => t.id === o.id && t.account === o.account) || {
                account: o.account,
                id: o.id,
                from: "",
                subject: o.subject,
                date: "",
              },
            ];
          } else if (said === "all") picked = list.slice(0, 50);
          else
            picked = [
              ...new Set(
                said
                  .split(/[\s,;]+|and/)
                  .filter(Boolean)
                  .map((x) => Number(x)),
              ),
            ].map((k) => {
              if (!list[k - 1]) throw new OwnRefused(`There's no number ${k} in the list (1 to ${list.length}).`);
              return list[k - 1];
            });
          if (!picked.length) throw new OwnRefused("Nothing is listed to do that to.");
          const bad = picked.find((t) => !writable().includes(t.account));
          if (bad)
            throw new OwnRefused(
              `${bad.account} can only be read: the user connects it again in Settings → Accounts to organise it.`,
            );
          const names =
            picked
              .slice(0, 4)
              .map((t) => `"${t.subject}"${t.from ? ` from ${t.from}` : ""}`)
              .join(", ") + (picked.length > 4 ? ` and ${picked.length - 4} more` : "");
          const go = async () => {
            for (const t of picked) await moveThread(t.account, t.id, action);
            await deskCommand({ do: "reload" }, false);
            return {
              text: `${ACTIONS[action][1]}: ${picked.length === 1 ? names : plural(picked.length, "conversation")}.${action === "trash" ? " (Gmail empties the bin after 30 days; it can be taken out again until then.)" : ""}`,
            };
          };
          // (A mark or a star on a few is put back the same way, so nobody is asked; what leaves the inbox is.)
          if (LIGHT.includes(action) && picked.length <= 5) return go();
          return {
            ask: `${ACTIONS[action][0]}: ${picked.length === 1 ? names : `${plural(picked.length, "conversation")}: ${names}`}?`,
            go,
          };
        },
        ctx.ask,
      );
      return { text: r.text };
    },
  };

  const guide =
    kind === "talk"
      ? "Mail (the user's Gmail): you drive it yourself, directly, never through a task. Mail is on the user's screen. mail_search finds mail and shows it in Mail; mail_open opens one by its number (\"the second one\"), next or previous; mail_back goes back to the list; mail_read reads one to answer from it. To write: mail_write opens the compose window (ask what it should say if they didn't tell you), mail_fill changes it as they speak (to, subject, the text, a paragraph more, a shorter version), mail_read_draft reads it back. mail_organize marks as read or unread and stars a few at once. mail_send, and mail_organize when it archives, bins, moves or takes many, are never done at once: they answer with the question; ask it aloud (who it goes to and the subject), and only after the user said yes in their own next message call change_confirm."
      : "Mail (the user's Gmail): mail_search finds mail and shows it in Mail (its list and search field), mail_open opens one there by its number in the list, mail_back goes back to the list, mail_read reads one to answer from it. To write: mail_write opens Mail's compose window (a new email, a reply, a forward), mail_fill changes it as the user tells you, mail_read_draft reads it back. mail_send sends what the window shows and always asks the user first; mail_organize marks as read or unread and stars a few at once, and asks first before it archives, bins, moves or takes more than five.";
  // (What Mail shows right now, when a window has it: what "that one" and "the second one" mean. Earlier answers about
  // Mail may be out of date: the person also uses it by hand.)
  const desk = deskPages() && deskState().at ? deskState() : null;
  const onScreen = desk
    ? ` Mail shows right now: ${desk.view.text}${
        desk.items.length
          ? ` The list: ${desk.items
              .slice(0, 10)
              .map((t, i) => `${i + 1}. ${t.from}, "${t.subject}", ${when(t.date)}`)
              .join("; ")}.`
          : ""
      } What you said or were told about Mail earlier may be out of date: use the tools for what's in it now.`
    : "";
  return {
    id: "mail",
    name: "Mail",
    description:
      "Your connected Gmail accounts: the chat finds mail and shows it in Mail, opens it, and writes emails in Mail's compose window as you tell it; sending is asked first, every time.",
    icon: "mail",
    builtIn: true,
    url: "",
    page: "",
    version: "",
    guide: guide + onScreen,
    enabled: on,
    running: on,
    problem: on ? "" : "no Gmail account connected (Settings → Accounts)",
    wants: [],
    restart: false,
    examples: [],
    grants: { models: false, gmail: false, drive: false, cloud: false },
    // Only for models on this computer or another computer of the person's (their mail goes to that computer then),
    // unless the person allowed the ones online (Settings → Accounts).
    offeredTo: (p: Provider) => p.place !== "online" || readSettings().mail.cloud,
    tools: [search, open, read, back, write, fill, readDraft, send, organize],
  };
}
