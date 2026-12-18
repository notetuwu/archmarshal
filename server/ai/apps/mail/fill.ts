// The email being written changed (mail_fill, leaving what the person typed since) and read back (mail_read_draft).
import type { Fill } from "../../../shared/mail-desk";
import { deskCommand, deskPages } from "../../mail-desk";
import { OwnRefused } from "../../own/tools";
import type { LiveTool } from "../app";
import { composeNow, composeText, NO_PAGE, NOT_OPEN, plural, seen, text, when, words, type MailHelp } from "./util";

/** mail_fill: the email being written changed. */
export function fillTool({ own, shown }: MailHelp): LiveTool {
  return {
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
}

/** mail_read_draft: the email being written read back. */
export function readDraftTool(): LiveTool {
  return {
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
}
