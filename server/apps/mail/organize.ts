// mail_organize: conversations archived, binned, moved, marked as read or unread, starred.
import type { DeskItem } from "../../../shared/mail-desk";
import { moveThread } from "../../google";
import { deskCommand, deskState } from "../../mail-desk";
import { askFirst, OwnRefused } from "../../own/tools";
import type { LiveTool } from "../app";
import { conversation, plural, text, when, writable, type MailHelp } from "./util";
import { shownList } from "./query";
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

/** mail_organize: archive, bin, mark, star. */
export function organizeTool({ own }: MailHelp): LiveTool {
  return {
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
}
