// What Mail's page (MailView.tsx) is given: whether it shows, what a card asked for, the models, the scheme, the
// unread count, the chat to put beside it, and what it tells the portal.
import type { ReactNode } from "react";
import type { PortalView } from "../../../shared/mail-desk";
import type { Focus, ModelList } from "../../../shared/types";
import type { MailTarget } from "../types";

export interface Props {
  hidden: boolean;
  target: MailTarget | null;
  models: ModelList;
  model: string;
  onModel: (id: string) => void;
  scheme: "light" | "dark";
  /** Unread mail as the portal last counted it: when it changes, the list is looked at again. */
  unread: number;
  /** A chat about the open conversation, as a panel. */
  /** On the phone's page (phone/Phone.tsx): one column, the places as a row, the chat as a sheet. */
  phone?: boolean;
  chat: (
    side: { focus: Focus | null; hints: string[]; say?: { text: string; n: number } },
    key: number,
    hidden: boolean,
  ) => ReactNode;
  onSettings: () => void;
  /** What Mail shows, in the portal's words (shared/mail-desk.ts PortalView), whenever that changes: for "that one" and
   *  "the second one". Senders and subjects only, never what an email says. */
  onView?: (view: PortalView) => void;
}
