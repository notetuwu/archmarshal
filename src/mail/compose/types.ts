// What an email being written is: its fields, the files it carries, and the handle the chat's mail tools reach it by.
import type { DeskCompose, Fill } from "../../../shared/mail-desk";

export interface Kept {
  n: number;
  name: string;
  size: number;
}
export interface Draft {
  account: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  /** The text as written, with its formatting; `text` is for a draft that arrives as plain words (from the chat). */
  html: string;
  text?: string;
  /** The email this answers or passes on (its id), and the conversation it's in. */
  reply?: string;
  forward?: string;
  thread?: string;
  /** Put the original's text under a reply. */
  quote: boolean;
  /** Files that go along from an email already in the account: a forward's original, or the kept draft itself. */
  carry?: { id: string; files: Kept[] };
  /** For a draft that's continued: what it's kept as in Gmail, and the emails it follows. */
  draftId?: string;
  inReplyTo?: string;
  references?: string;
}
export interface Contact {
  name: string;
  address: string;
}
export interface Attached {
  name: string;
  type: string;
  size: number;
  data: string;
}
export const emptyDraft = (account: string): Draft => ({
  account,
  to: "",
  cc: "",
  bcc: "",
  subject: "",
  html: "",
  quote: false,
});

/** What the chat's mail tools do to the window (through MailView, shared/mail-desk.ts): read it as it is, change its
 *  fields where the person hasn't changed them meanwhile, and send it as it is once the person said yes. */
export interface ComposeHandle {
  state: () => DeskCompose;
  fill: (set: Fill, base: Partial<Record<string, string>>) => { changed: string[]; kept: string[] };
  /** "" once sent, else why not. */
  send: (expect: DeskCompose) => Promise<string>;
}
