// What Mail gets from the server (server's mail routes): conversations, emails, accounts, labels, a page of the list;
// and what a card in the chat asks Mail to show.
import type { Draft, Kept } from "./compose";

export interface Thread {
  id: string;
  account: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  count: number;
  unread: boolean;
  starred: boolean;
  attachment: boolean;
  draft: boolean;
}
export interface Msg {
  id: string;
  account: string;
  subject: string;
  from: string;
  name: string;
  address: string;
  to: string;
  cc: string;
  replyTo: string;
  date: string;
  text: string;
  html: string;
  files: Kept[];
  mine: boolean;
  draft: boolean;
  threadId: string;
}
export interface Full {
  id: string;
  account: string;
  subject: string;
  messages: Msg[];
  unread: boolean;
  starred: boolean;
  inbox: boolean;
  trash: boolean;
  spam: boolean;
  labels: string[];
}
export interface Account {
  email: string;
  expired?: boolean;
  readOnly?: boolean;
}
export interface Unread {
  total: number;
  by: Record<string, number>;
}
export interface Page {
  accounts: Account[];
  threads: Thread[];
  next: string;
  unread?: Unread;
  signatures?: Record<string, string>;
}
export interface Label {
  id: string;
  name: string;
}
/** What a card in the chat asked for: an email to show, or a draft to open for writing. */
export interface MailTarget {
  n: number;
  account?: string;
  id?: string;
  compose?: Partial<Draft>;
}
