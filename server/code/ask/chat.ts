// "Continue in a chat": the questions and answers made into a chat (of the folder's project, when it's one), with the
// code as the first message's context.
import type { ChatMessage, ModelMessage } from "../../../shared/types";
import { newProjectChat } from "../../projects";
import { newChat, readChat, writeChat } from "../../store";
import { keptAway, projectOf } from "../kept-away";
import { Bad, MAX } from "./common";
import { aboutOf, linesOf, str } from "./prompt";

// ---- Continue in a chat ----
export async function makeChat(b: any): Promise<{ chatId: string; project?: string }> {
  const about = aboutOf(b);
  if (keptAway(about.root, about.rel))
    throw new Bad(403, "This file is kept from the model (the project's settings), so nothing of it goes into a chat.");
  const turns: { q: string; a: string; model: string }[] = (Array.isArray(b?.turns) ? b.turns : [])
    .slice(0, 30)
    .map((t: any) => ({ q: str(t?.q, MAX.q).trim(), a: str(t?.a, MAX.a * 2).trim(), model: str(t?.model, 300) }))
    .filter((t: { q: string; a: string }) => t.q && t.a);
  if (!turns.length) throw new Bad(400, "Ask something first: a chat is made of the questions and their answers.");
  const project = projectOf(about.root);
  const title = turns[0].q.replace(/\s+/g, " ").trim().slice(0, 70);
  let chat;
  if (project) {
    const id = await newProjectChat(project.id, { title });
    chat = readChat(id);
    if (!chat) throw new Bad(500, "The chat was made, but it couldn't be read back.");
  } else {
    chat = newChat();
    chat.title = title;
  }
  // The code is the first message's context, as a text file sent with it (the chat shows it as a chip to open).
  const name =
    `${about.rel || about.path}, ${linesOf(about.from, about.to)}${about.kind === "function" && about.name ? ` (${about.name})` : ""}`.replace(
      /[\]\n]/g,
      " ",
    );
  const file = `\n\n[File: ${name}]\n\`\`\`\n${about.code.replace(/```/g, "'''")}\n\`\`\``;
  const now = Date.now(),
    messages: ChatMessage[] = [],
    history: ModelMessage[] = [];
  turns.forEach((t, i) => {
    const q = i === 0 ? `${t.q}${file}` : t.q,
      at = now - (turns.length - i) * 2;
    messages.push(
      { role: "user", text: q, at },
      { role: "assistant", parts: [{ type: "text", text: t.a }], ...(t.model ? { model: t.model } : {}), at: at + 1 },
    );
    history.push({ role: "user", content: q }, { role: "assistant", content: t.a });
  });
  chat.messages = messages;
  chat.history = history;
  chat.updatedAt = now;
  writeChat(chat);
  return { chatId: chat.id, ...(project ? { project: project.id } : {}) };
}
