// mail_write: Mail's compose window opened for a new email, a reply or a forward, filled with what the model gives.
import { readThread } from "../../google";
import { deskCommand, deskPages } from "../../mail-desk";
import { OwnRefused } from "../../own/tools";
import type { LiveTool } from "../app";
import { accounts, composeNow, composeText, NO_PAGE, seen, text, words, writable, type MailHelp } from "./util";
import { pick } from "./pick";

/** mail_write: the compose window opened and filled in. */
export function writeTool({ own, shown }: MailHelp): LiveTool {
  return {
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
}
