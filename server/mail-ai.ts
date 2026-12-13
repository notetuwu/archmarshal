// The model's part in Mail: writing an email from a few words, answering the conversation that's open, correcting or
// rewording a draft, and summing up a conversation. It only ever produces text for the person to read or edit: what
// is sent is what's in the message box when they press Send.
//
// Mail is private: as with the chat's mail tools, a model over the internet only gets it when Settings → Accounts
// allows that.
import type { ModelMessage } from "../shared/types";
import { askModel, findModel } from "./ai";
import { type Thread, listThreads, readThread } from "./google";
import { readSettings } from "./store";

export const MAIL_TASKS = ["write", "fix", "shorter", "formal", "friendly", "translate", "summarize"] as const;
export type MailTask = (typeof MAIL_TASKS)[number];
export interface MailAsk {
  task: MailTask; model: string;
  /** What's in the message box now. */
  draft?: string;
  /** What the person asked for ("say yes, but a week later"); for "translate", the language. */
  instruction?: string;
  /** The conversation it's about, when there is one, and the email being written (who to, the subject). */
  account?: string; thread?: string; to?: string; subject?: string; forward?: boolean;
}

const BODY_ONLY = "Answer with the email's text only: no subject line, no explanation before or after, no quotation marks around it, no Markdown.";
const REWORD: Record<string, string> = {
  fix: "Correct the spelling, grammar and punctuation of this email. Change nothing else: keep its wording, tone, language and line breaks.",
  shorter: "Make this email shorter and more to the point. Keep everything that matters, its language and its tone.",
  formal: "Reword this email to be more formal and polite. Keep what it says and its language.",
  friendly: "Reword this email to be warmer and friendlier. Keep what it says and its language.",
};

/** The conversation as the model reads it: its last few emails, newest last, cut to fit. */
async function conversation(account: string, thread: string) {
  const t = await readThread(account, thread), last = t.messages.slice(-4), room = Math.floor(12_000 / last.length);
  return `Subject: ${t.subject}\n\n${last.map((m) => `--- ${m.mine ? "From the user" : `From ${m.from}`}, ${m.date.slice(0, 16).replace("T", " ")} ---\n${m.text.slice(0, room)}`).join("\n\n")}`;
}

/** The JSON object in a model's answer (models like to wrap it in words or a code fence): the last one that reads. */
function jsonIn(text: string): any {
  for (let to = text.lastIndexOf("}"); to > 0; to = text.lastIndexOf("}", to - 1)) {
    for (let from = text.lastIndexOf("{", to); from >= 0; from = from ? text.lastIndexOf("{", from - 1) : -1) {
      try { return JSON.parse(text.slice(from, to + 1)); } catch { /* not from here */ }
    }
  }
  return null;
}
/** Words that say nothing about which email is meant (English and German). */
const FILLER = new Set("the a an of for from to in on at by with about and or my me i we our that this it is was were be been have has had what which who when where how email emails mail mails message wrote sent got received find looking look search der die das den dem des ein eine einen einem einer und oder von für fuer mit über ueber an am im in zu zum zur auf aus bei mein meine meinen meinem mir mich ich wir unser was welche welcher wer wann wo wie ist war waren hat hatte haben mail mails nachricht geschrieben geschickt bekommen suche finde".split(" "));
/** The telling words of a description, for searching with when the model's own searches find nothing. */
const keywords = (text: string) => [...new Set(text.toLowerCase().replace(/[^\p{L}\p{N}\s@.-]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !FILLER.has(w)))].slice(0, 6);

export type FindStep =
  | { type: "status"; text: string }
  /** What the searches found, before the model has picked: shown at once. */
  | { type: "found"; searches: { q: string; n: number }[]; threads: Thread[] }
  /** The same conversations, the fitting ones first. */
  | { type: "picked"; threads: Thread[]; picked: number };

/** Finding mail by describing it ("the hotel confirmation for December", "what my landlord wrote about the heating"):
 *  the model turns the description into searches Gmail understands, those are run (and plainer ones made from the
 *  description's own words when they find little), and the model then picks, from what was found, the conversations
 *  that fit. Each step is told as it happens, so the person sees what was looked for and how much each search found. */
export async function mailFind(ask: { model: string; text: string; accounts: string[] }, tell: (step: FindStep) => void, signal: AbortSignal): Promise<void> {
  const found = findModel(ask.model), wanted = String(ask.text || "").trim().slice(0, 600);
  if (!found) throw new Error("Pick a model first (the message box of the chat, or Settings → Local models or Online models).");
  if (found.provider.place === "online" && !readSettings().mail.cloud) throw new Error("This model runs over the internet, and mail is only shown to models on this computer or your other computers. Pick one of those, or allow it in Settings → Accounts.");
  if (!wanted) throw new Error("Describe the email you're looking for.");
  const say = async (system: string, user: string) => (await askModel({ ...found, signal, tools: [], onText: () => {}, onThinking: () => {}, messages: [{ role: "system", content: system }, { role: "user", content: user }] })).text;

  tell({ type: "status", text: "Thinking of what to search for…" });
  const today = new Date().toISOString().slice(0, 10);
  const answer = await say(
    "You turn a description of an email into Gmail searches. Answer with JSON only, no explanation.",
    `Today is ${today}. The user is looking for an email in their Gmail and describes it like this:\n\n"${wanted}"\n\nGive three Gmail searches that would find it: the most exact first, then wider ones.\n`
    + `Rules:\n- Two to four telling words per search. Never the whole description, never filler words: Gmail only finds emails that contain every word.\n`
    + `- The email may be in another language than the description (often German or English): give both with OR in brackets, like (rechnung OR invoice).\n`
    + `- A company or person: as a plain word (sonnblick), or from:sonnblick only if they are clearly the sender.\n`
    + `- A time ("last month", "in December", "last year"): after:YYYY/MM/DD and before:YYYY/MM/DD, or newer_than:3m. Leave time out of the last, widest search.\n`
    + `- has:attachment or filename:pdf only if they mention an attachment or a document.\n`
    + `Example for "the hotel confirmation for my trip to Salzburg in December": {"queries": ["salzburg (hotel OR booking OR buchung OR reservierung) (confirmation OR bestätigung)", "salzburg (hotel OR booking OR buchung)", "salzburg hotel"]}\n`
    + `Answer as {"queries": ["…", "…", "…"]}.`,
  ).catch((e) => { if (signal.aborted) throw e; return ""; });
  const json = jsonIn(answer);
  // (A model that answered with lines instead of JSON: its lines are the searches.)
  const own: string[] = (Array.isArray(json?.queries) ? json.queries : json ? [] : answer.split("\n").map((l) => l.replace(/^[\s\d.)*-]+|^["'`]+|["'`,]+$/g, "")).filter((l) => l && l.length < 120 && !/[.:]$/.test(l)))
    .map((q: unknown) => String(q || "").trim().slice(0, 200)).filter(Boolean).slice(0, 3);
  const words = keywords(wanted);
  // Plainer searches from the description's own words: all of the first few, then any of them.
  const plain = [words.slice(0, 3).join(" "), words.length > 1 ? `{${words.join(" ")}}` : ""].filter(Boolean);

  const seen = new Map<string, Thread>(), searches: { q: string; n: number }[] = [];
  const run = async (q: string) => {
    if (searches.some((s) => s.q === q)) return;
    tell({ type: "status", text: `Searching for ${q}…` });
    let n = 0;
    for (const got of await Promise.all(ask.accounts.map((a) => listThreads(a, { query: q, max: 10 }).catch(() => ({ threads: [] as Thread[] }))))) for (const t of got.threads) { n++; if (!seen.has(`${t.account}/${t.id}`)) seen.set(`${t.account}/${t.id}`, t); }
    searches.push({ q, n });
  };
  for (const q of own) { if (seen.size >= 30) break; await run(q); }
  // The model's searches found little (or it gave none): the plainer ones are tried too.
  for (const q of plain) { if (seen.size >= 8) break; await run(q); }
  if (!searches.length) throw new Error("Nothing to search for came out of that. Describe it with a few more words.");
  const all = [...seen.values()].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
  tell({ type: "found", searches, threads: all });
  if (all.length < 2) return tell({ type: "picked", threads: all, picked: all.length });

  // Which of them fit: the model reads their senders, subjects and first words.
  tell({ type: "status", text: `Picking what fits from ${all.length} conversations…` });
  const second = jsonIn(await say(
    "You pick the emails that match a description. Answer with JSON only, no explanation.",
    `Today is ${today}. The user is looking for: "${wanted}"\n\nThese conversations were found (number | date | who | subject | first words):\n${all.map((t, i) => `${i + 1} | ${t.date.slice(0, 10)} | ${t.from} | ${t.subject} | ${t.snippet.slice(0, 200)}`).join("\n")}\n\nWhich of them are what the user is looking for? Only the ones that really fit, the best first; an empty list if none does. Answer as {"matches": [numbers]}.`,
  ).catch((e) => { if (signal.aborted) throw e; return ""; }));
  const order = [...new Set((Array.isArray(second?.matches) ? second.matches : []).map((n: unknown) => Number(n) - 1).filter((n: number) => Number.isInteger(n) && n >= 0 && n < all.length))] as number[];
  // The ones it picked come first; the rest stay below, in case it was wrong.
  tell({ type: "picked", threads: [...order.map((n) => all[n]), ...all.filter((_t, i) => !order.includes(i))], picked: order.length });
}

/** Runs one task, handing the text on as it's written. */
export async function mailAi(ask: MailAsk, onText: (delta: string) => void, signal: AbortSignal): Promise<void> {
  const found = findModel(ask.model);
  if (!found) throw new Error("Pick a model first (the message box of the chat, or Settings → Local models or Online models).");
  if (found.provider.place === "online" && !readSettings().mail.cloud) throw new Error("This model runs over the internet, and mail is only shown to models on this computer or your other computers. Pick one of those, or allow it in Settings → Accounts.");
  const draft = String(ask.draft || "").slice(0, 20_000), instruction = String(ask.instruction || "").trim().slice(0, 2000);
  const about = ask.account && ask.thread ? await conversation(ask.account, ask.thread) : "";
  let system = `You help the user with their email. ${BODY_ONLY}`, user: string;

  if (ask.task === "summarize") {
    if (!about) throw new Error("There's no conversation to sum up.");
    system = "You sum up email conversations for the user, who is busy. Be brief and exact; never add what isn't there.";
    user = `Sum up this conversation in the language it's written in: first one line on what it's about, then up to five short points with what matters (dates, amounts, what's asked of the user, what's still open).${instruction ? ` ${instruction}` : ""}\n\n${about}`;
  } else if (ask.task === "translate") {
    if (!draft.trim()) throw new Error("There's nothing to translate yet.");
    // (Also an email being read, in Mail: all of it, as it stands.)
    user = `Translate this email into ${instruction || "English"}. Translate all of it and add nothing; keep its tone and line breaks, and leave names, addresses and links as they are.\n\n${draft}`;
  } else if (ask.task !== "write") {
    if (!draft.trim()) throw new Error("Write something first: there's nothing to reword yet.");
    user = `${REWORD[ask.task]}\n\n${draft}`;
  } else {
    system += ` Write as the user (${ask.account || "the sender"}), in the first person. Write in the language of the conversation, or of the user's request when there's no conversation, unless told otherwise. Match how formal the other side is. Never invent facts, dates, prices or promises: where something only the user knows is needed, put it in [square brackets] for them to fill in. End with a closing, and the user's name only if it shows in their own earlier emails.`;
    const what = instruction || (about ? (ask.forward ? "Write a short note to go with this forwarded email." : "Write a fitting reply to the last email.") : "");
    if (!what && !draft.trim()) throw new Error("Say in a few words what the email should say.");
    user = [
      about ? `${ask.forward ? "The email being forwarded" : "The conversation being answered"}:\n\n${about}` : `A new email${ask.to ? ` to ${ask.to.slice(0, 300)}` : ""}${ask.subject ? `, subject "${ask.subject.slice(0, 300)}"` : ""}.`,
      draft.trim() ? `The user's draft so far:\n\n${draft}` : "",
      `What the user wants: ${what || "Finish and improve the draft."}`,
    ].filter(Boolean).join("\n\n");
  }
  const messages: ModelMessage[] = [{ role: "system", content: system }, { role: "user", content: user }];
  const answer = await askModel({ ...found, messages, tools: [], signal, onText, onThinking: () => {} });
  if (!answer.text.trim()) throw new Error("The model answered with nothing. Try again, or another model.");
}
