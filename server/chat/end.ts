// The end of a turn, stopped or not: steps still running are closed, and the model's history is left whole.
import type { ChatMessage } from "../../shared/types";
import type { Turn } from "./types";

export function closeTurn(t: Turn, reply: ChatMessage) {
  const { chat, parts, signal, send, save } = t;
  // Cancelled part way: a tool still marked as running is closed, and the model's history stays well-formed (every
  // tool call has its result).
  for (const p of parts)
    if (p.type === "tool" && (p.status === "running" || p.status === "asking")) {
      p.status = "error";
      p.note = "Cancelled";
      delete p.ask;
    }
  // (Research that stopped part way keeps the sources it had: they're still listed.)
  for (const p of parts)
    if (p.type === "research" && p.status === "running") {
      p.status = "error";
      p.note = signal.aborted ? "Stopped" : "Didn't finish";
      send({ type: "research", part: p });
    }
  const last = chat.history.at(-1);
  // Stopped (or failed) before the answer was whole: what there is of it stands as the answer.
  if (last?.role === "user")
    chat.history.push({
      role: "assistant",
      content: parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join("") || "(no answer)",
    });
  else if (last?.role === "assistant" && last.toolCalls?.length)
    for (const c of last.toolCalls)
      chat.history.push({ role: "tool", content: "Cancelled by the user.", toolCallId: c.id, toolName: c.name });
  else if (last?.role === "tool") {
    const asked = [...chat.history].reverse().find((m) => m.role === "assistant" && m.toolCalls?.length);
    for (const c of asked?.toolCalls || [])
      if (!chat.history.some((m) => m.role === "tool" && m.toolCallId === c.id))
        chat.history.push({ role: "tool", content: "Cancelled by the user.", toolCallId: c.id, toolName: c.name });
  }
  delete reply.writing;
  save();
}
