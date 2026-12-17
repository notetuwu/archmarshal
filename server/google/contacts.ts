// People to suggest while an address is typed, taken from the mail itself.
import { gmail } from "./gmail";
import { sender, header } from "./parse";

/** People to suggest while an address is typed: who the account wrote to lately (first), and who wrote to it. Taken
 *  from the mail itself, so no permission for Google's contacts is asked for. Kept for a quarter of an hour. */
const contactsKept = new Map<string, { at: number; list: { name: string; address: string }[] }>();
export async function contacts(email: string): Promise<{ name: string; address: string }[]> {
  const kept = contactsKept.get(email);
  if (kept && Date.now() - kept.at < 15 * 60_000) return kept.list;
  const seen = new Map<string, { name: string; address: string; n: number }>();
  for (const [label, heads, weight, most] of [
    ["SENT", ["To", "Cc"], 3, "40"],
    ["INBOX", ["From"], 1, "25"],
  ] as const) {
    const ids: string[] = (
      (await gmail(email, `/messages?${new URLSearchParams({ labelIds: label, maxResults: most })}`)).messages || []
    ).map((m: any) => String(m.id));
    // (A few at a time: Gmail limits how fast one account may be asked.)
    for (let i = 0; i < ids.length; i += 15) {
      for (const m of await Promise.all(
        ids
          .slice(i, i + 15)
          .map((id) =>
            gmail(email, `/messages/${id}?format=metadata&${heads.map((h) => `metadataHeaders=${h}`).join("&")}`).catch(
              () => null,
            ),
          ),
      )) {
        for (const h of heads)
          for (const one of header(m || {}, h.toLowerCase()).split(/,(?![^"]*"[^"]*(?:"[^"]*"[^"]*)*$)/)) {
            const who = sender(one.trim()),
              key = who.address.toLowerCase();
            if (
              !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(key) ||
              key === email.toLowerCase() ||
              /no-?reply|donotreply|notification/i.test(key)
            )
              continue;
            const was = seen.get(key);
            seen.set(key, {
              name: was?.name && was.name !== was.address ? was.name : who.name,
              address: who.address,
              n: (was?.n || 0) + weight,
            });
          }
      }
    }
  }
  const list = [...seen.values()]
    .sort((a, b) => b.n - a.n)
    .slice(0, 300)
    .map(({ name, address }) => ({ name: name === address ? "" : name, address }));
  contactsKept.set(email, { at: Date.now(), list });
  return list;
}
