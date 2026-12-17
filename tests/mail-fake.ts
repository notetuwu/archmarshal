// A stand-in for Gmail, for tests only: a small mailbox in memory with a few dozen made-up emails (purchases from
// Steam this year and last, newsletters, a conversation, a booking and an invoice with files), answering the same
// requests server/google.ts sends Gmail's API. It's loaded only when the server is started with MAIL_FAKE=1 (google.ts
// imports it by its path then); the normal start never loads it. Nothing leaves this computer: sending only adds the
// email to the box and to `sentLog`.
export const FAKE_ACCOUNT = "you@example.com";

interface File {
  name: string;
  type: string;
  size: number;
  data: string;
}
interface M {
  id: string;
  threadId: string;
  labels: string[];
  from: string;
  to: string;
  cc: string;
  subject: string;
  date: number;
  text: string;
  html?: string;
  files: File[];
  messageId: string;
  category?: string;
  history: number;
}

const box: M[] = [];
const drafts = new Map<string, string>();
/** What was sent, newest last (for the tests). */
export const sentLog: { to: string; cc: string; subject: string; text: string; threadId: string }[] = [];
let n = 1000,
  history = 1;
const id = () => (n++).toString(16).padStart(8, "a") + "f00d";
const day = (iso: string) => new Date(`${iso}T09:30:00`).getTime();
const ME = `You Tester <${FAKE_ACCOUNT}>`;

function add(o: {
  thread?: string;
  from: string;
  to?: string;
  cc?: string;
  subject: string;
  date: number;
  text: string;
  html?: string;
  labels?: string[];
  files?: { name: string; type: string; size?: number }[];
  category?: string;
}) {
  const mid = id();
  const m: M = {
    id: mid,
    threadId: o.thread || mid,
    labels: o.labels || ["INBOX"],
    from: o.from,
    to: o.to || ME,
    cc: o.cc || "",
    subject: o.subject,
    date: o.date,
    text: o.text,
    html: o.html,
    files: (o.files || []).map((f) => ({
      ...f,
      size: f.size || 48_000,
      data: Buffer.from(`(the file ${f.name})`).toString("base64url"),
    })),
    messageId: `<${mid}@fake.mail>`,
    category: o.category,
    history: history++,
  };
  box.push(m);
  return m;
}

const STEAM = "Steam <noreply@steampowered.com>";
const receipt = (game: string, item: string, price: string, date: string, labels = ["INBOX"]) =>
  add({
    from: STEAM,
    subject: "Thank you for your Steam purchase!",
    date: day(date),
    category: "purchases",
    labels,
    text: `Hello,\n\nThank you for your recent purchase on Steam.\n\n${game}: ${item}\nTotal: ${price}\nPayment method: PayPal\nDate issued: ${date}\n\nThe Steam Team`,
  });
// Purchases: Warframe three times this year and once last year, and one other game.
receipt("Warframe", "75 Platinum", "4,99€", "2026-11-20", ["INBOX", "UNREAD", "Label_1"]);
receipt("Warframe", "Prime Access: Gauss Prime Pack", "89,99€", "2026-08-02", ["INBOX", "Label_1"]);
receipt("Hades II", "Hades II", "29,99€", "2026-05-05", ["INBOX", "Label_1"]);
receipt("Warframe", "370 Platinum", "19,99€", "2026-03-14", ["INBOX", "Label_1"]);
receipt("Warframe", "170 Platinum", "9,99€", "2025-06-10", ["INBOX", "Label_1"]);
add({
  from: STEAM,
  subject: "Baldur's Gate 3 from your wishlist is on sale!",
  date: day("2026-12-01"),
  category: "promotions",
  text: "An item on your Steam wishlist is on sale: Baldur's Gate 3, -40%, until 15 December.",
});
add({
  from: "Steam Support <support@steampowered.com>",
  subject: "Your Steam account: new sign-in",
  date: day("2026-04-22"),
  text: "We noticed a new sign-in to your Steam account from a new device. If this was you, there's nothing to do.",
});

// A conversation of three: Anna asks, the person answers, Anna answers back (unread).
const a1 = add({
  from: "Anna Berger <anna.berger@example.org>",
  subject: "Dinner on Friday?",
  date: day("2026-12-09"),
  text: "Hi! Would you like to come over for dinner on Friday? Around 7. Ben is coming too.\n\nAnna",
});
add({
  thread: a1.threadId,
  from: ME,
  to: "Anna Berger <anna.berger@example.org>",
  subject: "Re: Dinner on Friday?",
  date: day("2026-12-09") + 3_600_000,
  labels: ["SENT"],
  text: "Hi Anna, I'd love to! Shall I bring dessert?\n\nYou",
});
add({
  thread: a1.threadId,
  from: "Anna Berger <anna.berger@example.org>",
  subject: "Re: Dinner on Friday?",
  date: day("2026-12-10"),
  labels: ["INBOX", "UNREAD"],
  text: "Dessert would be lovely. See you Friday at 7!\n\nAnna",
});

// Newsletters.
add({
  from: "Figma <news@figma.example>",
  subject: "What's new in Figma: December",
  date: day("2026-12-11"),
  category: "promotions",
  labels: ["INBOX", "UNREAD"],
  text: "Dev Mode gets faster, and variables come to prototypes. Read the full update on our blog. Unsubscribe any time.",
});
add({
  from: "The Verge <newsletter@verge.example>",
  subject: "Verge Weekly: the year in gadgets",
  date: day("2026-12-12"),
  category: "promotions",
  labels: ["INBOX", "UNREAD"],
  text: "This week: the year in gadgets, the best phones of 2026, and a look at what's coming. Unsubscribe.",
});
add({
  from: "Duolingo <hello@duolingo.example>",
  subject: "Your weekly progress",
  date: day("2026-12-07"),
  category: "promotions",
  text: "You practised 5 days this week and earned 1,240 XP. Keep your streak going!",
});
add({
  from: "Figma <news@figma.example>",
  subject: "What's new in Figma: November",
  date: day("2026-11-10"),
  category: "promotions",
  text: "Slides are here, and grids got better. Unsubscribe any time.",
});

// A booking with a ticket, an invoice, a note from the landlord, photos from a friend and the answer to them.
add({
  from: "Deutsche Bahn <buchungsbestaetigung@bahn.example>",
  subject: "Deine Buchungsbestätigung: Berlin – München, 18.12.2026",
  date: day("2026-10-02"),
  labels: ["INBOX", "Label_2"],
  text: "Vielen Dank für Ihre Buchung. Hinfahrt am 18.12.2026, 08:34 ab Berlin Hbf, Wagen 7, Platz 45. Ihr Ticket finden Sie im Anhang.",
  files: [{ name: "Ticket_Berlin_Muenchen.pdf", type: "application/pdf" }],
});
add({
  from: "Hosting Co Billing <billing@hosting.example>",
  subject: "Your invoice for December",
  date: day("2026-12-02"),
  labels: ["INBOX", "Label_1"],
  text: "Your invoice INV-2026-1207 for 12,00€ is attached. It will be charged to your card on 5 December.",
  files: [{ name: "INV-2026-1207.pdf", type: "application/pdf" }],
});
add({
  from: "Thomas Wagner <t.wagner@hausverwaltung.example>",
  subject: "Heizung im Dezember",
  date: day("2026-11-28"),
  text: "Guten Tag, am 3. Dezember wird zwischen 9 und 12 Uhr die Heizung gewartet. Bitte sorgen Sie dafür, dass die Heizkörper zugänglich sind. Mit freundlichen Grüßen, Thomas Wagner",
});
const b1 = add({
  from: "Ben Ortiz <ben.ortiz@example.net>",
  subject: "Photos from the trip",
  date: day("2026-09-15"),
  text: "Here are the photos from the lake! The one with the boat is my favourite.\n\nBen",
  files: [
    { name: "lake-1.jpg", type: "image/jpeg" },
    { name: "lake-2.jpg", type: "image/jpeg" },
  ],
});
add({
  thread: b1.threadId,
  from: ME,
  to: "Ben Ortiz <ben.ortiz@example.net>",
  subject: "Re: Photos from the trip",
  date: day("2026-09-16"),
  labels: ["SENT"],
  text: "These are great, thank you! The boat one is going on my wall.\n\nYou",
});
add({
  from: "GitHub <noreply@github.example>",
  subject: "[archmarshal] A new release is out",
  date: day("2026-12-05"),
  text: "A new release was published. See what's new on the releases page.",
});
add({
  from: "GitHub <noreply@github.example>",
  subject: "Your security alert digest",
  date: day("2026-11-30"),
  text: "1 dependency of yours has a known issue. Update it to the latest version.",
});
add({
  from: "Mia Chen <mia.chen@example.com>",
  subject: "Book club: next meeting",
  date: day("2026-11-18"),
  text: "Next book club is on 4 January. We're reading The Left Hand of Darkness. Who's hosting?",
});
add({
  from: "Paket Service <info@paket.example>",
  subject: "Ihr Paket kommt heute",
  date: day("2026-12-12"),
  labels: ["INBOX", "UNREAD"],
  text: "Ihr Paket wird heute zwischen 14 und 18 Uhr zugestellt.",
});
add({
  from: "Old Friend <old.friend@example.org>",
  subject: "Long time no see",
  date: day("2025-02-03"),
  text: "Hey, how have you been? We should catch up some time.",
});
add({
  from: "Spammy <win@prize.example>",
  subject: "You have won!",
  date: day("2026-12-08"),
  labels: ["SPAM"],
  text: "Click here to claim your prize.",
});

const LABELS = [
  { id: "Label_1", name: "Receipts" },
  { id: "Label_2", name: "Travel" },
];

// ---- Gmail's search, as far as the portal uses it ------------------------------------------------------------------------

type Pred = (m: M) => boolean;
const lc = (s: string) => s.toLowerCase();
function dateOf(v: string) {
  const m = v.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime() : NaN;
}
function ago(v: string) {
  const m = v.match(/^(\d+)([dmy])$/i);
  if (!m) return NaN;
  const d = new Date();
  const k = Number(m[1]);
  if (m[2] === "d") d.setDate(d.getDate() - k);
  else if (m[2] === "m") d.setMonth(d.getMonth() - k);
  else d.setFullYear(d.getFullYear() - k);
  return d.getTime();
}
const where = (labels: string[], place: string) =>
  (
    ({
      inbox: labels.includes("INBOX"),
      sent: labels.includes("SENT"),
      spam: labels.includes("SPAM"),
      trash: labels.includes("TRASH"),
      drafts: labels.includes("DRAFT"),
      draft: labels.includes("DRAFT"),
      starred: labels.includes("STARRED"),
      anywhere: true,
    }) as Record<string, boolean>
  )[place] ?? false;

function pred(field: string, value: string): Pred {
  const v = lc(value.replace(/^"|"$/g, ""));
  switch (field) {
    case "from":
      return (m) => (v === "me" ? m.labels.includes("SENT") || m.labels.includes("DRAFT") : lc(m.from).includes(v));
    case "to":
      return (m) => lc(`${m.to} ${m.cc}`).includes(v);
    case "cc":
      return (m) => lc(m.cc).includes(v);
    case "subject":
      return (m) => lc(m.subject).includes(v);
    case "has":
      return (m) =>
        v === "attachment"
          ? m.files.length > 0
          : v === "userlabels"
            ? m.labels.some((l) => l.startsWith("Label_"))
            : false;
    case "filename":
      return (m) => m.files.some((f) => lc(f.name).includes(v));
    case "is":
      return (m) =>
        v === "unread"
          ? m.labels.includes("UNREAD")
          : v === "read"
            ? !m.labels.includes("UNREAD")
            : v === "starred"
              ? m.labels.includes("STARRED")
              : v === "important"
                ? false
                : false;
    case "in":
      return (m) => where(m.labels, v);
    case "label":
      return (m) => {
        const l = LABELS.find((x) => lc(x.name).replace(/[\s/&]+/g, "-") === v);
        return !!l && m.labels.includes(l.id);
      };
    case "category":
      return (m) => (v === "primary" ? !m.category : m.category === v);
    case "after":
      return (m) => m.date >= dateOf(v);
    case "before":
      return (m) => m.date < dateOf(v);
    case "newer_than":
      return (m) => m.date >= ago(v);
    case "older_than":
      return (m) => m.date < ago(v);
    case "larger":
    case "smaller":
    case "list":
    case "deliveredto":
      return () => true;
    default:
      return (m) => lc(`${m.from} ${m.to} ${m.subject} ${m.text} ${m.files.map((f) => f.name).join(" ")}`).includes(v);
  }
}

/** A Gmail search as a test of one email: words (all must be there), "phrases", field:value, -not, (groups), a OR b, {any of}. */
export function parseQuery(q: string): { test: Pred; places: boolean } {
  const tokens = q.match(/"[^"]*"|[(){}]|-(?=\S)|[^\s(){}"]+:(?=\()|[^\s(){}"]+:"[^"]*"|[^\s(){}]+/g) || [];
  let i = 0,
    places = false;
  const peek = () => tokens[i];
  function unary(field: string): Pred {
    const t = tokens[i++];
    if (t === undefined) return () => true;
    if (t === "-") {
      const p = unary(field);
      return (m) => !p(m);
    }
    if (t === "(") {
      const p = and(field, ")");
      i++;
      return p;
    }
    if (t === "{") {
      const list: Pred[] = [];
      while (i < tokens.length && peek() !== "}") list.push(orTerm(field));
      i++;
      return (m) => list.some((p) => p(m));
    }
    const op = t.match(/^([a-z_]+):(.*)$/i);
    if (
      op &&
      /^(from|to|cc|bcc|subject|has|is|in|label|category|filename|after|before|newer_than|older_than|larger|smaller|list|deliveredto)$/i.test(
        op[1],
      )
    ) {
      const f = lc(op[1]);
      if (f === "in") places = true;
      if (!op[2] && peek() === "(") {
        i++;
        const p = and(f, ")");
        i++;
        return p;
      }
      return pred(f, op[2]);
    }
    return pred(field, t);
  }
  function orTerm(field: string): Pred {
    let p = unary(field);
    while (peek() === "OR") {
      i++;
      const left = p,
        right = unary(field);
      p = (m) => left(m) || right(m);
    }
    return p;
  }
  function and(field: string, end?: string): Pred {
    const list: Pred[] = [];
    while (i < tokens.length && peek() !== end) list.push(orTerm(field));
    return (m) => list.every((p) => p(m));
  }
  const test = and("any");
  return { test, places };
}

// ---- The API ----------------------------------------------------------------------------------------------------------

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");
function asGmail(m: M, format: string) {
  const headers = [
    ["From", m.from],
    ["To", m.to],
    ["Subject", m.subject],
    ["Date", new Date(m.date).toUTCString()],
    ["Message-ID", m.messageId],
    ...(m.cc ? [["Cc", m.cc]] : []),
  ].map(([name, value]) => ({ name, value }));
  const base = {
    id: m.id,
    threadId: m.threadId,
    labelIds: [...m.labels],
    snippet: m.text.replace(/\s+/g, " ").slice(0, 140),
    internalDate: String(m.date),
    historyId: String(m.history),
  };
  if (format === "minimal") return base;
  const files = m.files.map((f, k) => ({
    filename: f.name,
    mimeType: f.type,
    headers: [],
    body: { attachmentId: `att${k}`, size: f.size },
  }));
  if (format === "metadata") return { ...base, payload: { mimeType: "multipart/mixed", headers, parts: files } };
  const words = [
    { mimeType: "text/plain", filename: "", body: { data: b64(m.text), size: m.text.length } },
    ...(m.html ? [{ mimeType: "text/html", filename: "", body: { data: b64(m.html), size: m.html.length } }] : []),
  ];
  return {
    ...base,
    payload: {
      mimeType: "multipart/mixed",
      headers,
      parts: [{ mimeType: "multipart/alternative", parts: words }, ...files],
    },
  };
}
const threadsOf = (list: M[]) => {
  const by = new Map<string, M[]>();
  for (const m of list) by.set(m.threadId, [...(by.get(m.threadId) || []), m]);
  return [...by.values()].map((ms) => ms.sort((a, b) => a.date - b.date));
};
function matching(params: URLSearchParams): M[] {
  const q = params.get("q") || "",
    label = params.get("labelIds") || "",
    withBin = params.get("includeSpamTrash") === "true";
  if (q) {
    const { test, places } = parseQuery(q);
    return box.filter((m) => test(m) && (places || !(m.labels.includes("SPAM") || m.labels.includes("TRASH"))));
  }
  return box.filter(
    (m) =>
      (!label || m.labels.includes(label)) &&
      (withBin || label === "SPAM" || label === "TRASH" || !(m.labels.includes("SPAM") || m.labels.includes("TRASH"))),
  );
}
function page<T>(list: T[], params: URLSearchParams) {
  const max = Math.max(1, Number(params.get("maxResults")) || 100),
    from = Number(params.get("pageToken")) || 0;
  return { items: list.slice(from, from + max), next: from + max < list.length ? String(from + max) : "" };
}
function threadHistory(ms: M[]) {
  return String(Math.max(...ms.map((m) => m.history)));
}

/** Gmail's raw email (what google.ts compose() makes): its fields and its plain text. */
function parseRaw(raw: string) {
  const [head] = raw.split(/\r\n\r\n/);
  const field = (name: string) =>
    decodeWords(
      (
        head
          .replace(/\r\n[ \t]+/g, " ")
          .split("\r\n")
          .find((l) => lc(l).startsWith(`${lc(name)}:`)) || ""
      ).replace(/^[^:]*:\s*/, ""),
    );
  const text =
    raw.match(
      /Content-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)/,
    )?.[1] || "";
  return {
    to: field("To"),
    cc: field("Cc"),
    subject: field("Subject"),
    inReplyTo: field("In-Reply-To"),
    text: Buffer.from(text.replace(/\s+/g, ""), "base64").toString("utf8"),
  };
}
const decodeWords = (s: string) =>
  s.replace(/=\?UTF-8\?B\?([^?]*)\?=\s*/gi, (_m, d: string) => Buffer.from(d, "base64").toString("utf8")).trim();
function unpack(body: Buffer) {
  const s = body.toString("utf8");
  const about = JSON.parse(s.match(/application\/json; charset=UTF-8\r\n\r\n([\s\S]*?)\r\n--/)?.[1] || "{}");
  const raw = s.match(/message\/rfc822\r\n\r\n([\s\S]*)\r\n--[^\r\n]*--\r\n$/)?.[1] || "";
  return { about, ...parseRaw(raw) };
}

/** One request, as Gmail's API would answer it (the part after /gmail/v1/users/me). */
export async function fakeGmail(
  email: string,
  pathAndQuery: string,
  init: { method?: string; json?: any; body?: Buffer; base?: string } = {},
): Promise<any> {
  if (email !== FAKE_ACCOUNT) throw new Error(`Gmail answered 404: no account ${email}`);
  const method = init.method || "GET",
    url = new URL(pathAndQuery, "http://fake"),
    p = url.pathname,
    params = url.searchParams;
  const upload = !!init.base?.includes("/upload/");
  let m: RegExpMatchArray | null;
  if (upload && p === "/messages/send" && init.body) {
    const got = unpack(init.body),
      thread = String(got.about?.threadId || "");
    const sent = add({
      thread: box.some((x) => x.threadId === thread) ? thread : undefined,
      from: ME,
      to: got.to,
      cc: got.cc,
      subject: got.subject,
      date: Date.now(),
      text: got.text,
      labels: ["SENT"],
    });
    sentLog.push({ to: got.to, cc: got.cc, subject: got.subject, text: got.text, threadId: sent.threadId });
    return { id: sent.id, threadId: sent.threadId };
  }
  if (upload && (p === "/drafts" || p.startsWith("/drafts/")) && init.body) {
    const got = unpack(init.body),
      had = p.split("/")[2] || "";
    if (had && drafts.has(had)) {
      const old = drafts.get(had)!;
      box.splice(
        box.findIndex((x) => x.id === old),
        1,
      );
    }
    const thread = String(got.about?.message?.threadId || "");
    const kept = add({
      thread: box.some((x) => x.threadId === thread) ? thread : undefined,
      from: ME,
      to: got.to,
      cc: got.cc,
      subject: got.subject,
      date: Date.now(),
      text: got.text,
      labels: ["DRAFT"],
    });
    const did = had && drafts.has(had) ? had : `r${id()}`;
    drafts.set(did, kept.id);
    return { id: did, message: { id: kept.id, threadId: kept.threadId } };
  }
  if (p === "/drafts" && method === "GET")
    return { drafts: [...drafts].map(([did, mid]) => ({ id: did, message: { id: mid } })) };
  if ((m = p.match(/^\/drafts\/([\w-]+)$/)) && method === "DELETE") {
    const mid = drafts.get(m[1]);
    drafts.delete(m[1]);
    if (mid)
      box.splice(
        box.findIndex((x) => x.id === mid),
        1,
      );
    return {};
  }
  if (p === "/labels")
    return {
      labels: [
        ...["INBOX", "SENT", "DRAFT", "SPAM", "TRASH", "STARRED", "UNREAD"].map((x) => ({
          id: x,
          name: x,
          type: "system",
        })),
        ...LABELS.map((l) => ({ ...l, type: "user" })),
      ],
    };
  if ((m = p.match(/^\/labels\/(\w+)$/))) {
    const label = m[1];
    return {
      id: label,
      threadsUnread: threadsOf(box.filter((x) => x.labels.includes(label) && !x.labels.includes("TRASH"))).filter(
        (ms) => ms.some((x) => x.labels.includes("UNREAD")),
      ).length,
    };
  }
  if (p === "/messages" && method === "GET") {
    const list = matching(params).sort((a, b) => b.date - a.date),
      got = page(list, params);
    return {
      messages: got.items.map((x) => ({ id: x.id, threadId: x.threadId })),
      ...(got.next ? { nextPageToken: got.next } : {}),
      resultSizeEstimate: list.length,
    };
  }
  if ((m = p.match(/^\/messages\/([\w-]+)\/attachments\/att(\d+)$/))) {
    const msg = box.find((x) => x.id === m![1]);
    const f = msg?.files[Number(m[2])];
    if (!f) throw new Error("Gmail answered 404: Not Found");
    return { data: f.data, size: f.size };
  }
  if ((m = p.match(/^\/messages\/([\w-]+)$/)) && method === "GET") {
    const msg = box.find((x) => x.id === m![1]);
    if (!msg) throw new Error("Gmail answered 404: Not Found");
    return asGmail(msg, params.get("format") || "full");
  }
  if (p === "/threads" && method === "GET") {
    const hits = new Set(matching(params).map((x) => x.threadId));
    const list = threadsOf(box.filter((x) => hits.has(x.threadId))).sort((a, b) => b.at(-1)!.date - a.at(-1)!.date),
      got = page(list, params);
    return {
      threads: got.items.map((ms) => ({ id: ms[0].threadId, historyId: threadHistory(ms) })),
      ...(got.next ? { nextPageToken: got.next } : {}),
      resultSizeEstimate: list.length,
    };
  }
  if ((m = p.match(/^\/threads\/([\w-]+)$/)) && method === "GET") {
    const ms = box.filter((x) => x.threadId === m![1]).sort((a, b) => a.date - b.date);
    if (!ms.length) throw new Error("Gmail answered 404: Not Found");
    return {
      id: m[1],
      historyId: threadHistory(ms),
      messages: ms.map((x) => asGmail(x, params.get("format") || "full")),
    };
  }
  if ((m = p.match(/^\/threads\/([\w-]+)\/(modify|trash|untrash)$/)) && method === "POST") {
    const ms = box.filter((x) => x.threadId === m![1]);
    if (!ms.length) throw new Error("Gmail answered 404: Not Found");
    const addIds: string[] =
      m[2] === "trash" ? ["TRASH"] : m[2] === "untrash" ? ["INBOX"] : init.json?.addLabelIds || [];
    const removeIds: string[] =
      m[2] === "trash" ? ["INBOX"] : m[2] === "untrash" ? ["TRASH"] : init.json?.removeLabelIds || [];
    for (const x of ms) {
      x.labels = [...new Set([...x.labels.filter((l) => !removeIds.includes(l)), ...addIds])];
      x.history = history++;
    }
    return { id: m[1] };
  }
  throw new Error(`Gmail answered 400: the stand-in doesn't know ${method} ${p}`);
}
/** How a thread is labelled now (for the tests). */
export const labelsOf = (threadId: string) => [
  ...new Set(box.filter((x) => x.threadId === threadId).flatMap((x) => x.labels)),
];
