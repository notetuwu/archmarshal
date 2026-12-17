// Mail's places (Gmail's boxes), what undoes a move and what a move's toast says, and the keys kept in the browser.
import { FileText, Inbox, Mails, SendHorizontal, ShieldAlert, Star, Trash2, type LucideIcon } from "lucide-react";

/** Gmail's box for all mail: no label. */
export const ALL_MAIL = "";
/** The places: Gmail's id, the English name the model is told, the key of the name shown, the icon. */
export const PLACES: [string, string, string, LucideIcon][] = [
  ["INBOX", "Inbox", "places.inbox", Inbox],
  ["STARRED", "Starred", "places.starred", Star],
  ["SENT", "Sent", "places.sent", SendHorizontal],
  ["DRAFT", "Drafts", "places.drafts", FileText],
  [ALL_MAIL, "All mail", "places.all", Mails],
  ["SPAM", "Spam", "places.spam", ShieldAlert],
  ["TRASH", "Bin", "places.bin", Trash2],
];
export const UNDO: Record<string, string> = {
  archive: "inbox",
  inbox: "archive",
  trash: "untrash",
  untrash: "trash",
  spam: "notspam",
  notspam: "spam",
};
/** The toast after a move: keys of the mail namespace. */
export const DONE: Record<string, string> = {
  archive: "toast.archived",
  inbox: "toast.movedToInbox",
  trash: "toast.movedToBin",
  untrash: "toast.restored",
  spam: "toast.markedSpam",
  notspam: "toast.movedToInbox",
};
export const NOTIFY = "portal-mail-notify",
  DARK = "portal-mail-dark",
  LANG = "portal-mail-lang";
