// mail_send: the email being written sent, exactly as the window shows it, only on the person's yes.
import { deskCommand, deskPages } from "../../mail-desk";
import { type Proposal, askFirst, OwnRefused } from "../../own/tools";
import type { LiveTool } from "../app";
import { composeNow, NO_PAGE, NOT_OPEN, plural, text, when, words, type MailHelp } from "./util";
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

/** mail_send: the email sent, once the person said yes. */
export function sendTool({ own }: MailHelp): LiveTool {
  return {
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
}
