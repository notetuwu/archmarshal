// What the person might write next: after an answer, the chat's model is asked for the most likely next message, and
// the message box offers it in faded letters (Tab takes it). One short call with the end of the conversation only, so
// it costs little; nothing is kept. Off in Settings → Chat.
import { askModel, findModel } from "./ai";
import { strataRunning } from "./strata";
import { readChat } from "./store";
import { lastAsked } from "./chat";
import type { ChatMessage, ModelMessage } from "../shared/types";

const SYSTEM = `You predict what a person will write next to their assistant. You are shown the end of their conversation. Reply with the one message the person would most likely send now, exactly as they would type it, in their voice and their language: 2 to 12 words, one line, no quotes, no explanation.

It must be something they would obviously say at this point: the natural next step of the work ("run the tests", "commit this", "now do the same for the settings page"), the answer to a question the assistant just asked, or the go-ahead for something it offered ("yes, do that").

Never write something the assistant would say. Never a question back to the person, never thanks or praise, never a new idea they have shown no interest in. If no next message is obvious, reply with exactly: NONE`;

const ends = (s: string, n: number) => (s.length > n ? `…${s.slice(-n)}` : s);
const said = (m: ChatMessage) =>
  (m.parts?.length
    ? m.parts
        .filter((p) => p.type === "text")
        .map((p) => (p as { text: string }).text)
        .join("\n\n")
    : m.text || ""
  ).trim();

/** POST /api/suggest {chatId, model} → {text}: the next message, or "" when none is obvious (or the model said
 *  something that isn't one). It never fails loudly: a suggestion that doesn't come is simply not shown. */
export async function suggestNext(b: any, signal?: AbortSignal): Promise<{ text: string }> {
  const chat = typeof b?.chatId === "string" ? readChat(b.chatId) : null,
    found = findModel(String(b?.model || ""));
  const last = chat?.messages.at(-1);
  // (Only after an answer that is whole and says something.)
  if (!chat || !found || !last || last.role !== "assistant" || last.writing || last.cut || !said(last))
    return { text: "" };
  // A suggestion never starts a model: Strata's is read from the disk onto the graphics card, which nobody asked for by
  // getting an answer from another model. (Seen on 2026-12-13: in conversation mode, with the chat's own model one of
  // Strata's and another model talking, every reply started Strata.)
  if (found.provider.id === "strata" && !(await strataRunning())) return { text: "" };
  const tail = chat.messages
    .slice(-6)
    .map(
      (m) =>
        `${m.role === "user" ? "PERSON" : "ASSISTANT"}:\n${m.role === "user" ? (m.text || "(a picture)").slice(0, 600) : ends(said(m) || "(it worked, without words)", 1800)}`,
    )
    .join("\n\n");
  let answer;
  try {
    answer = await askModel({
      ...found,
      tools: [],
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45_000)]) : AbortSignal.timeout(45_000),
      onText: () => {},
      onThinking: () => {},
      // (Strata keeps one conversation in mind: asked on its own, this made the chat's next answer wait until everything
      // was read again. So it's asked as the chat's next message, when the chat was what was asked last.)
      ...(found.provider.id === "strata" && lastAsked?.chatId === chat.id && lastAsked.model === b.model
        ? {
            tools: lastAsked.tools,
            messages: [
              ...lastAsked.messages,
              {
                role: "user" as const,
                content: `${SYSTEM}\n\nThat is asked of you now, about this conversation: the person's next message, and nothing else. Call no tool.`,
              },
            ],
          }
        : {
            messages: [
              { role: "system", content: SYSTEM },
              { role: "user", content: `The end of the conversation:\n\n${tail}\n\nThe person's next message:` },
            ] as ModelMessage[],
          }),
    });
  } catch {
    return { text: "" };
  }
  const line =
    answer.text
      .trim()
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)[0] || "";
  const text = line
    .replace(/^(PERSON|USER)\s*:\s*/i, "")
    .replace(/^["“'`]+|["”'`]+$/g, "")
    .trim();
  // (Not a suggestion: nothing obvious, an essay, or the assistant talking.)
  if (!text || /^none\b/i.test(text) || text.length > 110 || text.split(/\s+/).length > 16) return { text: "" };
  return { text };
}
