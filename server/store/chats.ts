// Chats, one JSON file each in data/chats: read, written, made, deleted, listed and searched. Lists come from the index
// (chat-index.ts), which writeChat and deleteChat keep up to date; only readChat reads a whole chat.
import crypto from "node:crypto";
import fs from "node:fs";
import type { Chat, ChatSummary } from "../../shared/types";
import { chatInfos, chatTexts, noteDeleted, noteWritten } from "./chat-index";
import { CHATS, chatFile } from "./paths";

export function readChat(id: string): Chat | null {
  const f = chatFile(id);
  try {
    return f ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
  } catch {
    return null;
  }
}
export function writeChat(chat: Chat) {
  const f = chatFile(chat.id);
  if (!f) return;
  fs.mkdirSync(CHATS, { recursive: true });
  fs.writeFileSync(f, JSON.stringify(chat));
  noteWritten(chat);
}
export function newChat(): Chat {
  const now = Date.now();
  return { id: crypto.randomUUID(), title: "New chat", createdAt: now, updatedAt: now, messages: [], history: [] };
}
export function deleteChat(id: string) {
  const f = chatFile(id);
  if (!f) return;
  fs.rmSync(f, { force: true });
  noteDeleted(id);
}

/** The chats, newest first; with `q`, only those that mention it (in the title or a message), with the line it's in. */
export function listChats(q = ""): ChatSummary[] {
  const needle = q.trim().toLowerCase();
  return chatInfos().flatMap((c): ChatSummary[] => {
    const sum = { id: c.id, title: c.title, updatedAt: c.updatedAt };
    if (!needle) return [sum];
    const hit = chatTexts(c.id).find((t) => t.toLowerCase().includes(needle));
    if (!hit && !c.title.toLowerCase().includes(needle)) return [];
    if (!hit) return [sum];
    const at = hit.toLowerCase().indexOf(needle),
      from = Math.max(0, at - 50);
    return [
      {
        ...sum,
        snippet: `${from ? "…" : ""}${hit.slice(from, at + needle.length + 90).replace(/\s+/g, " ")}${hit.length > at + needle.length + 90 ? "…" : ""}`,
      },
    ];
  });
}
