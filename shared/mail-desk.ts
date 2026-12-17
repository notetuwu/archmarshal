// Mail's desk: what the Mail page shows and what's in its compose window, as the page tells the server, and what the
// chat's mail tools (server/apps/mail.ts) ask the page to do: show a search, open a conversation, go back to the list,
// open the compose window, change its fields, send what it shows (only after the person said yes). The server keeps
// it in server/mail-desk.ts; the page hears the commands in src/mailDesk.ts and does them in MailView and MailCompose.

/** What an app's page is showing, in the portal's words (the contract for apps' pages, `portal-view`): a title, what is
 *  on screen in plain words (at most 600 characters), and the things on it that can be pointed at (up to 20). For Mail:
 *  senders and subjects, never what an email says. */
export interface PortalView {
  title: string;
  text: string;
  items?: { id: string; label: string }[];
}

/** A conversation in the list the page shows. */
export interface DeskItem {
  account: string;
  id: string;
  from: string;
  subject: string;
  date: string;
  unread?: boolean;
}

/** The email being written, as its window shows it now: `body` is its text in plain words, without the signature. */
export interface DeskCompose {
  kind: "new" | "reply" | "forward" | "draft";
  account: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  body: string;
  files: string[];
}
export const COMPOSE_FIELDS = ["to", "cc", "bcc", "subject", "body"] as const;
export type ComposeField = (typeof COMPOSE_FIELDS)[number];

/** What the page last said it shows. */
export interface DeskState {
  /** The search in Mail's search field ("" for none), and the place shown without one ("Inbox"). */
  query: string;
  place: string;
  items: DeskItem[];
  /** The conversation open in the reading view. */
  open: { account: string; id: string; subject: string } | null;
  compose: DeskCompose | null;
  view: PortalView;
  at: number;
}

/** A change to the email being written. Each field that's set is replaced, but only if it still holds `base`'s value
 *  (what the tool read): what the person typed since is never written over. `add` goes under the text as a paragraph
 *  of its own; `replace` changes one passage of it. */
export interface Fill {
  to?: string;
  cc?: string;
  bcc?: string;
  subject?: string;
  body?: string;
  add?: string;
  replace?: { find: string; with: string };
}

export type DeskOrder =
  | { do: "search"; q: string }
  | { do: "open"; account: string; thread: string }
  | { do: "list" }
  /** The compose window opened with these fields (src/MailCompose.tsx Draft). */
  | { do: "compose"; draft: Record<string, unknown>; open?: { account: string; thread: string } }
  | { do: "fill"; set: Fill; base: Partial<Record<ComposeField, string>> }
  /** The page says what it shows now (and what's in the compose window). */
  | { do: "report" }
  /** Send what the compose window shows, if it still is `expect`. */
  | { do: "send"; expect: DeskCompose }
  /** The list is read again (conversations were archived or moved). */
  | { do: "reload" }
  /** The chat `chat` asks the person (its card's Allow or Deny) whether to send it; "" when that's over. */
  | { do: "asking"; text: string; chat: string };
/** A command as the page gets it: `front` brings Mail to the front first (a turn that is the person's own). */
export type DeskCommand = DeskOrder & { id: number; front: boolean };

/** What the page answers to a command. */
export interface DeskAck {
  id: number;
  ok: boolean;
  error?: string;
  compose?: DeskCompose | null;
  /** For "fill": the fields changed, and those left as the person typed them. */ changed?: string[];
  kept?: string[];
}
