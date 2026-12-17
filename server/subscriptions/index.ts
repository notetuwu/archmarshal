// Subscriptions: the mailing lists and newsletters in the connected Gmail accounts, and taking the person off them.
//
// A list is any sender whose mail carries a List-Unsubscribe header (what Gmail's own "Unsubscribe" link uses). The
// last six months are looked through, grouped by sender address, the busiest first. Unsubscribing uses what the
// sender offers, best first:
//   - one click (RFC 8058): a POST to the sender's https address, which takes the person off without a page;
//   - an email to the address the sender gives for it (sent from the account, like Gmail does);
//   - a web page only: that can't be done from here safely (it may ask questions), so its link is handed back to open.
// Who was unsubscribed from, and when, is kept in data/unsubscribed.json: a sender still writing days later shows up.
// Optionally their emails already in the inbox are archived (never deleted: they stay under All mail).
// Parts: scan.ts (finding the lists), leave.ts (the ways of leaving), done.ts (who was left).
import { gmailAccounts } from "../google";
import { type Done, markDone, readDone } from "./done";
import { archive, byEmail, oneClick } from "./leave";
import { type Found, type Sub, scan } from "./scan";

export type { Sub } from "./scan";

const view = (f: Found, done: Done): Sub => {
  const d = done[`${f.account}|${f.address}`];
  const { ways: w, ...rest } = f;
  return {
    ...rest,
    how: w.oneClick ? "oneclick" : w.mailto ? "mailto" : "web",
    ...(w.web ? { web: w.web } : {}),
    // (Mail that was already on its way when they were left is forgiven for two days.)
    ...(d
      ? { done: { ...d, since: f.date > new Date(new Date(d.at).getTime() + 2 * 86_400_000).toISOString() ? 1 : 0 } }
      : {}),
  };
};

/** The lists in these accounts, the busiest first. */
export async function listSubscriptions(accounts: string[], fresh = false): Promise<Sub[]> {
  const found = (await Promise.all(accounts.map((a) => scan(a, fresh)))).flat(),
    done = readDone();
  return found.map((f) => view(f, done)).sort((a, b) => b.count - a.count || b.date.localeCompare(a.date));
}

export interface Outcome {
  account: string;
  address: string;
  ok: boolean;
  how?: string;
  text: string;
  web?: string;
  archived?: number;
}

/** Takes the person off each of these lists (from what was found, never from links the page sends), one result each. */
export async function unsubscribe(
  picks: { account: string; address: string }[],
  o: { archive?: boolean },
  each: (r: Outcome) => void,
  signal: AbortSignal,
) {
  const live = new Set(
    gmailAccounts()
      .filter((a) => !a.expired)
      .map((a) => a.email),
  );
  const writable = new Set(
    gmailAccounts()
      .filter((a) => !a.expired && !a.readOnly)
      .map((a) => a.email),
  );
  const one = async ({ account, address }: { account: string; address: string }) => {
    const base = { account, address };
    if (!live.has(account)) return each({ ...base, ok: false, text: "That account isn't connected." });
    const f = (await scan(account, false)).find((x) => x.address === address);
    if (!f) return each({ ...base, ok: false, text: "Not on the list any more: look again." });
    let how = "",
      text = "";
    try {
      if (f.ways.oneClick) {
        try {
          await oneClick(f.ways.oneClick);
          how = "oneclick";
          text = "Unsubscribed.";
        } catch (e) {
          if (!f.ways.mailto) throw e;
        }
      }
      if (!how && f.ways.mailto) {
        if (!writable.has(account))
          throw new Error("this one is left by sending an email, and the account is connected for reading only");
        await byEmail(account, f.ways.mailto);
        how = "mailto";
        text = "Unsubscribe email sent.";
      }
      if (!how)
        return each({
          ...base,
          ok: false,
          how: "web",
          web: f.ways.web,
          text: "Only their web page can do it: open it to finish.",
        });
      markDone(account, address, how);
    } catch (e) {
      return each({
        ...base,
        ok: false,
        text: `Couldn't: ${(e as Error).message}.`,
        ...(f.ways.web ? { web: f.ways.web } : {}),
      });
    }
    let archived: number | undefined;
    if (o.archive && writable.has(account)) archived = await archive(account, address).catch(() => undefined);
    each({
      ...base,
      ok: true,
      how,
      text: archived ? `${text} ${archived} email${archived === 1 ? "" : "s"} archived.` : text,
      ...(archived != null ? { archived } : {}),
    });
  };
  // (A few at a time.)
  for (let i = 0; i < picks.length && !signal.aborted; i += 4) await Promise.all(picks.slice(i, i + 4).map(one));
}

/** A web page opened to leave a list counts as done (the person finishes it there). */
export function markOpened(account: string, address: string) {
  if (gmailAccounts().some((a) => a.email === account)) markDone(account, address, "web");
}
