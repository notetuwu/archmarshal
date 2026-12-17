// Chats, one JSON file each in data/chats: read, written, made, deleted, listed and searched.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Chat, ChatSummary } from "../../shared/types";
import { CHATS } from "./paths";

const chatFile = (id: string) => (/^[\w-]{6,40}$/.test(id) ? path.join(CHATS, `${id}.json`) : null);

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
}
export function newChat(): Chat {
  const now = Date.now();
  return { id: crypto.randomUUID(), title: "New chat", createdAt: now, updatedAt: now, messages: [], history: [] };
}
export function deleteChat(id: string) {
  const f = chatFile(id);
  if (f) fs.rmSync(f, { force: true });
}

export function allChats(): Chat[] {
  if (!fs.existsSync(CHATS)) return [];
  return fs
    .readdirSync(CHATS)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => {
      const c = readChat(f.slice(0, -5));
      return c ? [c] : [];
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}
const textOf = (c: Chat) =>
  c.messages.map((m) => m.text || (m.parts || []).map((p) => (p.type === "text" ? p.text : "")).join(" "));

/** The chats, newest first; with `q`, only those that mention it (in the title or a message), with the line it's in. */
export function listChats(q = ""): ChatSummary[] {
  const needle = q.trim().toLowerCase();
  return allChats().flatMap((c): ChatSummary[] => {
    const sum = { id: c.id, title: c.title, updatedAt: c.updatedAt };
    if (!needle) return [sum];
    const hit = textOf(c).find((t) => t.toLowerCase().includes(needle));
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
