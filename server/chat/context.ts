// Long chats: how full the model's context is, and summarizing the older messages before it overflows.
import type { Chat, ContextUse, ModelMessage, Provider } from "../../shared/types";
import { askModel } from "../ai";
import { readSettings } from "../store";

// ---- Long chats ----
// The whole conversation goes to the model on every turn, so a long one outgrows what the model can read (a local
// model then silently drops the start). Before that happens the older messages are summarized by the model itself and
// only the summary is sent from then on; the last couple of exchanges stay as they are. The page keeps every message.

const tokens = (m: ModelMessage) =>
  Math.ceil((m.content.length + (m.toolCalls ? JSON.stringify(m.toolCalls).length : 0)) / 3) +
  (m.images?.length || 0) * 1600;
/** What a picture takes: up to 1600 tokens with most models; Strata's reader makes 270 to 450 of any (measured). */
const pictureOf = (p: Provider) => (p.id === "strata" ? 450 : 1600);
/** Room kept for the instructions, the tools' descriptions and the answer. */
const RESERVED = 5000;

/** `most`: how much a conversation by voice keeps in mind (TalkTurn.most). */
export function contextUse(
  chat: Chat,
  provider: Provider,
  most = Infinity,
  /** What the instructions and the tools take, when it's known. */ base = 0,
): ContextUse {
  // What fills it: the summary of what came before, then the messages since, by who wrote them.
  const n = { summary: Math.ceil((chat.summary || "").length / 3), yours: 0, answers: 0, tools: 0, pictures: 0 };
  const byTool = new Map<string, number>();
  for (const m of chat.history.slice(chat.summarized || 0)) {
    const pictures = (m.images?.length || 0) * pictureOf(provider),
      text = tokens(m) - (m.images?.length || 0) * 1600;
    n.pictures += pictures;
    if (m.role === "tool") {
      n.tools += text;
      byTool.set(m.toolName || "a tool", (byTool.get(m.toolName || "a tool") || 0) + text);
    } else if (m.role === "user") n.yours += text;
    else n.answers += text;
  }
  const of = [...byTool]
    .map(([name, tokens]) => ({ name, tokens }))
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, 8);
  const parts = (
    [
      ["Summary of the earlier messages", n.summary],
      ["Your messages", n.yours],
      ["Answers", n.answers],
      ["What your apps' tools returned", n.tools],
      ["Pictures", n.pictures],
    ] as [string, number][]
  )
    .filter(([, t]) => t > 0)
    .map(([name, t]) => ({ name, tokens: t, ...(name.startsWith("What your apps") && of.length > 1 ? { of } : {}) }));
  // Ollama reads as much as Settings gives it; the services read far more, but long prompts cost money and time.
  const window = provider.kind === "ollama" ? Math.max(2000 + RESERVED, readSettings().ai.numCtx) : 0;
  return {
    used: parts.reduce((sum, p) => sum + p.tokens, 0),
    budget: Math.min(most, window ? Math.max(2000, window - Math.max(RESERVED, base + 1500)) : 60_000),
    parts,
    ...(window ? { window } : {}),
  };
}

/** Summarizes the history up to the `keep`-th last message of theirs (never in the middle of a tool call and its
 *  result); false when there's nothing older than that. */
export async function compactChat(
  chat: Chat,
  found: { provider: Provider; model: string },
  signal: AbortSignal,
  keep = 2,
): Promise<boolean> {
  const from = chat.summarized || 0;
  const theirs = chat.history.map((m, i) => (m.role === "user" ? i : -1)).filter((i) => i >= from);
  const cut = theirs.at(-keep) ?? -1;
  if (cut <= from) return false;
  const said = chat.history
    .slice(from, cut)
    .map((m) =>
      m.role === "user"
        ? `User: ${m.content}${m.images?.length ? ` [with ${m.images.length} picture${m.images.length > 1 ? "s" : ""}]` : ""}`
        : m.role === "tool"
          ? `Result of ${m.toolName}: ${m.content.slice(0, 2500)}`
          : `Assistant: ${m.content}${m.toolCalls?.length ? ` [used ${m.toolCalls.map((c) => `${c.name}(${JSON.stringify(c.args).slice(0, 400)})`).join(", ")}]` : ""}`,
    )
    .join("\n\n");
  const answer = await askModel({
    ...found,
    signal,
    tools: [],
    onText: () => {},
    onThinking: () => {},
    messages: [
      { role: "system", content: "You compress conversations so they can be continued later. Write only the summary." },
      {
        role: "user",
        content: `${chat.summary ? `Summary of what came before:\n${chat.summary}\n\n` : ""}The conversation since:\n\n${said}\n\nSummarize all of it in at most 350 words for the assistant who continues it: what the user wants and prefers, every fact, name, date and number that may be needed again, what the tools returned (trips, routes, what was shown to the user or accepted), what was decided, and anything still open. No preamble.`,
      },
    ],
  });
  if (!answer.text.trim()) return false;
  chat.summary = answer.text.trim();
  chat.summarized = cut;
  return true;
}
