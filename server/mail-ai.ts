// The model's part in Mail: writing an email from a few words, answering the conversation that's open, correcting or
// rewording a draft, and summing up a conversation. It only ever produces text for the person to read or edit: what
// is sent is what's in the message box when they press Send.
//
// Mail is private: as with the chat's mail tools, a model over the internet only gets it when Settings → Accounts
// allows that.
import type { ModelMessage } from "../shared/types";
import { askModel, findModel } from "./ai";
import { readThread } from "./google";
import { readSettings } from "./store";

export const MAIL_TASKS = ["write", "fix", "shorter", "formal", "friendly", "translate"] as const;
export type MailTask = (typeof MAIL_TASKS)[number];
export interface MailAsk {
  task: MailTask;
  model: string;
  /** What's in the message box now. */
  draft?: string;
  /** What the person asked for ("say yes, but a week later"); for "translate", the language. */
  instruction?: string;
  /** The conversation it's about, when there is one, and the email being written (who to, the subject). */
  account?: string;
  thread?: string;
  to?: string;
  subject?: string;
  forward?: boolean;
}

const BODY_ONLY =
  "Answer with the email's text only: no subject line, no explanation before or after, no quotation marks around it, no Markdown.";
const REWORD: Record<string, string> = {
  fix: "Correct the spelling, grammar and punctuation of this email. Change nothing else: keep its wording, tone, language and line breaks.",
  shorter: "Make this email shorter and more to the point. Keep everything that matters, its language and its tone.",
  formal: "Reword this email to be more formal and polite. Keep what it says and its language.",
  friendly: "Reword this email to be warmer and friendlier. Keep what it says and its language.",
};

/** The conversation as the model reads it: its last few emails, newest last, cut to fit. */
async function conversation(account: string, thread: string) {
  const t = await readThread(account, thread),
    last = t.messages.slice(-4),
    room = Math.floor(12_000 / last.length);
  return `Subject: ${t.subject}\n\n${last.map((m) => `--- ${m.mine ? "From the user" : `From ${m.from}`}, ${m.date.slice(0, 16).replace("T", " ")} ---\n${m.text.slice(0, room)}`).join("\n\n")}`;
}

/** Runs one task, handing the text on as it's written. */
export async function mailAi(ask: MailAsk, onText: (delta: string) => void, signal: AbortSignal): Promise<void> {
  const found = findModel(ask.model);
  if (!found)
    throw new Error("Pick a model first (the message box of the chat, or Settings → Local models or Online models).");
  if (found.provider.place === "online" && !readSettings().mail.cloud)
    throw new Error(
      "This model runs over the internet, and mail is only shown to models on this computer or your other computers. Pick one of those, or allow it in Settings → Accounts.",
    );
  const draft = String(ask.draft || "").slice(0, 20_000),
    instruction = String(ask.instruction || "")
      .trim()
      .slice(0, 2000);
  const about = ask.account && ask.thread ? await conversation(ask.account, ask.thread) : "";
  let system = `You help the user with their email. ${BODY_ONLY}`,
    user: string;

  if (ask.task === "translate") {
    if (!draft.trim()) throw new Error("There's nothing to translate yet.");
    // (Also an email being read, in Mail: all of it, as it stands.)
    user = `Translate this email into ${instruction || "English"}. Translate all of it and add nothing; keep its tone and line breaks, and leave names, addresses and links as they are.\n\n${draft}`;
  } else if (ask.task !== "write") {
    if (!draft.trim()) throw new Error("Write something first: there's nothing to reword yet.");
    user = `${REWORD[ask.task]}\n\n${draft}`;
  } else {
    system += ` Write as the user (${ask.account || "the sender"}), in the first person. Write in the language of the conversation, or of the user's request when there's no conversation, unless told otherwise. Match how formal the other side is. Never invent facts, dates, prices or promises: where something only the user knows is needed, put it in [square brackets] for them to fill in. End with a closing, and the user's name only if it shows in their own earlier emails.`;
    const what =
      instruction ||
      (about
        ? ask.forward
          ? "Write a short note to go with this forwarded email."
          : "Write a fitting reply to the last email."
        : "");
    if (!what && !draft.trim()) throw new Error("Say in a few words what the email should say.");
    user = [
      about
        ? `${ask.forward ? "The email being forwarded" : "The conversation being answered"}:\n\n${about}`
        : `A new email${ask.to ? ` to ${ask.to.slice(0, 300)}` : ""}${ask.subject ? `, subject "${ask.subject.slice(0, 300)}"` : ""}.`,
      draft.trim() ? `The user's draft so far:\n\n${draft}` : "",
      `What the user wants: ${what || "Finish and improve the draft."}`,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  const messages: ModelMessage[] = [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
  const answer = await askModel({ ...found, messages, tools: [], signal, onText, onThinking: () => {} });
  if (!answer.text.trim()) throw new Error("The model answered with nothing. Try again, or another model.");
}
