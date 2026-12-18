// mail_search: finds mail and shows it in Mail's list, the search in Mail's search field.
import type { Card } from "../../../shared/protocol";
import type { Fill } from "../../../shared/mail-desk";
import { deskCommand } from "../../mail-desk";
import { OwnRefused } from "../../own/tools";
import type { LiveTool } from "../app";
import { accounts, conversation, NO_PAGE, plural, text, when, words, type MailHelp } from "./util";
import { found, itemOf, line, listFor, mailQuery, PLACES } from "./query";

/** mail_search: finds mail and shows it in Mail. */
export function searchTool({ own, shown }: MailHelp): LiveTool {
  return {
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
      found.last = { query: q, items: threads.map((t) => ({ ...itemOf(t), snippet: t.snippet })) };
      const ack = await deskCommand({ do: "search", q }, front);
      const top = found.last.items.slice(0, 10),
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
}
