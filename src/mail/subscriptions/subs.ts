// Mail → Subscriptions' shared pieces: a sender as the server lists it, how leaving one went, and their words.
import { formatDate } from "../../i18n/format";

export interface Sub {
  account: string;
  address: string;
  name: string;
  count: number;
  date: string;
  subject: string;
  unread: number;
  how: "oneclick" | "mailto" | "web";
  web?: string;
  done?: { at: string; how: string; since: number };
}
export interface Outcome {
  account: string;
  address: string;
  ok: boolean;
  how?: string;
  text: string;
  web?: string;
}

export const key = (s: { account: string; address: string }) => `${s.account}|${s.address}`;
/** How a sender is left: the keys of its name and its tooltip. */
export const HOW: Record<Sub["how"], [string, string]> = {
  oneclick: ["subs.oneClick", "subs.oneClickTip"],
  mailto: ["subs.byEmail", "subs.byEmailTip"],
  web: ["subs.webPage", "subs.webPageTip"],
};
export function when(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : formatDate(d);
}
