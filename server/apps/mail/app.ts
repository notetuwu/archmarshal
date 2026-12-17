// Mail as an app of the chat: its tools, what the model is told about them and what Mail shows now, and to which
// models it is offered.
import type { Provider } from "../../../shared/types";
import { deskPages, deskState } from "../../mail-desk";
import type { Kind, OwnContext } from "../../own/tools";
import { turnByPerson } from "../../runs";
import { readSettings } from "../../store";
import type { LiveApp } from "../app";
import { live, when, type MailHelp } from "./util";
import { searchTool } from "./search";
import { backTool, openTool, readTool } from "./read";
import { writeTool } from "./write";
import { fillTool, readDraftTool } from "./fill";
import { sendTool } from "./send";
import { organizeTool } from "./organize";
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
  const help: MailHelp = { own, shown };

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
    tools: [
      searchTool(help),
      openTool(help),
      readTool(),
      backTool(help),
      writeTool(help),
      fillTool(help),
      readDraftTool(),
      sendTool(help),
      organizeTool(help),
    ],
  };
}
