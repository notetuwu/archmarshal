// Conversations, for the Mail page: listing, counting, labels, reading one whole, and organising one.
import { gmail, writable } from "./gmail";
import { fullMail } from "./messages";
import { sender, plain, header } from "./parse";

/** A conversation in a list: its subject, who wrote in it, its newest email's date and first words. */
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
/** The places to look: Gmail's own ("" is all mail), or one of the person's labels (by its id). */
export const BOXES = ["INBOX", "STARRED", "SENT", "DRAFT", "SPAM", "TRASH", ""];
export const isLabel = (id: string) => /^Label_[\w-]{1,60}$/.test(id);
const threadsKept = new Map<string, { history: string; thread: Thread }>();

/** The conversations in one place (or what a search finds anywhere), newest first, a page at a time. */
export async function listThreads(
  email: string,
  o: { query?: string; box?: string; max?: number; page?: string },
): Promise<{ threads: Thread[]; next: string }> {
  const query = (o.query || "").trim().slice(0, 300),
    box = BOXES.includes(o.box || "") || isLabel(o.box || "") ? o.box! : "INBOX";
  const found = await gmail(
    email,
    `/threads?${new URLSearchParams({
      maxResults: String(Math.min(30, o.max || 20)),
      ...(query ? { q: query } : {}),
      ...(box && !query ? { labelIds: box } : {}),
      ...(box === "SPAM" || box === "TRASH" ? { includeSpamTrash: "true" } : {}),
      ...(/^[\w-]{1,200}$/.test(o.page || "") ? { pageToken: o.page! } : {}),
    })}`,
  );
  const listed: { id: string; history: string }[] = (found.threads || [])
    .map((t: any) => ({ id: String(t.id), history: String(t.historyId || "") }))
    .filter((t: { id: string }) => /^[\w-]+$/.test(t.id));
  // A conversation that hasn't changed since it was last listed (Gmail says so with its history number) isn't asked
  // about again: looking at the list once more then costs next to nothing.
  const summary = async ({ id, history }: { id: string; history: string }): Promise<Thread> => {
    const key = `${email}/${id}`,
      kept = threadsKept.get(key);
    if (kept && history && kept.history === history) return kept.thread;
    const t = await gmail(email, `/threads/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`);
    const all: any[] = t.messages || [],
      last = all.at(-1) || {},
      has = (label: string) => all.some((m) => (m.labelIds || []).includes(label));
    // Who wrote in it, each once, in the order they joined; the person's own emails are "me".
    const names = [
      ...new Set(
        all.map((m) =>
          (m.labelIds || []).some((l: string) => l === "SENT" || l === "DRAFT") ? "me" : sender(header(m, "from")).name,
        ),
      ),
    ];
    const thread: Thread = {
      id,
      account: email,
      subject: header(all[0] || {}, "subject") || "(no subject)",
      from: names.slice(-3).join(", ") || "(nobody)",
      date: last.internalDate ? new Date(Number(last.internalDate)).toISOString() : "",
      snippet: plain(last.snippet),
      count: all.length,
      unread: has("UNREAD"),
      starred: has("STARRED"),
      attachment: all.some((m) => (m.payload?.parts || []).some((p: any) => p?.filename)),
      draft: has("DRAFT"),
    };
    if (threadsKept.size > 3000) threadsKept.clear();
    if (history) threadsKept.set(key, { history, thread });
    return thread;
  };
  // (A few at a time, not all at once.)
  const threads: Thread[] = [];
  for (let i = 0; i < listed.length; i += 8) threads.push(...(await Promise.all(listed.slice(i, i + 8).map(summary))));
  return { threads, next: typeof found.nextPageToken === "string" ? found.nextPageToken : "" };
}
/** How many conversations in the inbox are unread. */
export async function unreadCount(email: string): Promise<number> {
  return Number((await gmail(email, "/labels/INBOX")).threadsUnread) || 0;
}
/** The person's own labels (not Gmail's built-in places), by name. */
export async function listLabels(email: string): Promise<{ id: string; name: string }[]> {
  const all: any[] = (await gmail(email, "/labels")).labels || [];
  return all
    .filter((l) => l?.type === "user" && isLabel(String(l.id)))
    .map((l) => ({ id: String(l.id), name: String(l.name) }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A whole conversation, oldest email first. By its id, or (`byMessage`) by the id of one of its emails. */
export async function readThread(email: string, id: string, byMessage = false) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such conversation.");
  const threadId = byMessage ? String((await gmail(email, `/messages/${id}?format=minimal`)).threadId || "") : id;
  const t = await gmail(email, `/threads/${threadId}?format=full`);
  const messages = ((t.messages || []) as any[]).map((m) => fullMail(email, m));
  if (!messages.length) throw new Error("No such conversation.");
  const labels = new Set<string>(((t.messages || []) as any[]).flatMap((m) => m.labelIds || []));
  return {
    id: threadId,
    account: email,
    subject: messages[0].subject,
    messages,
    unread: labels.has("UNREAD"),
    starred: labels.has("STARRED"),
    inbox: labels.has("INBOX"),
    trash: labels.has("TRASH"),
    spam: labels.has("SPAM"),
    labels: [...labels].filter(isLabel),
  };
}

const MOVES: Record<string, { add?: string[]; remove?: string[] }> = {
  read: { remove: ["UNREAD"] },
  unread: { add: ["UNREAD"] },
  archive: { remove: ["INBOX"] },
  inbox: { add: ["INBOX"] },
  star: { add: ["STARRED"] },
  unstar: { remove: ["STARRED"] },
  spam: { add: ["SPAM"], remove: ["INBOX"] },
  notspam: { add: ["INBOX"], remove: ["SPAM"] },
};
/** Organising a conversation: read or unread, archived, starred, spam, labelled ("label:<id>", "unlabel:<id>"), or
 *  moved to the bin and back (Gmail empties the bin after 30 days; nothing is deleted for good from here). */
export async function moveThread(email: string, id: string, action: string) {
  if (!/^[\w-]{6,40}$/.test(id)) throw new Error("No such conversation.");
  writable(email);
  if (action === "trash" || action === "untrash")
    return void (await gmail(email, `/threads/${id}/${action}`, { method: "POST" }));
  const [verb, label] = action.split(":");
  const move =
    (verb === "label" || verb === "unlabel") && isLabel(label || "")
      ? verb === "label"
        ? { add: [label] }
        : { remove: [label] }
      : MOVES[action];
  if (!move) throw new Error("That can't be done to a conversation.");
  await gmail(email, `/threads/${id}/modify`, {
    method: "POST",
    json: { addLabelIds: move.add || [], removeLabelIds: move.remove || [] },
  });
}
