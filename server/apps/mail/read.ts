// Reading mail: one conversation opened in Mail (mail_open), read without showing it (mail_read), back to the list (mail_back).
import { deskCommand, deskState } from "../../mail-desk";
import type { LiveTool } from "../app";
import { conversation, NO_PAGE, text, when, type MailHelp } from "./util";
import { pick } from "./pick";

/** mail_open: one conversation in Mail's reading view. */
export function openTool({ own, shown }: MailHelp): LiveTool {
  return {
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
}

/** mail_read: one email read in full, shown as a card. */
export function readTool(): LiveTool {
  return {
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
}

/** mail_back: back to the list. */
export function backTool({ own, shown }: MailHelp): LiveTool {
  return {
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
}
