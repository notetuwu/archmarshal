// Checks a turn as a page asks for it (the body of POST /api/chat and /api/runs).
import path from "node:path";
import type { CodeAllow } from "../../shared/code";
import { screenOf, type TurnRequest } from "../chat";
import { readChat } from "../store";
import { talkOf } from "../talk";

/** A turn as a page asks for it (the body of POST /api/chat and /api/runs), checked; or what's wrong with it. */
export function turnOf(b: any): TurnRequest | string {
  // Pictures: a few, as base64 (the page has already made them small).
  const images = (Array.isArray(b?.images) ? b.images : [])
    .filter(
      (i: any) => /^image\/(jpeg|png|webp|gif)$/.test(i?.type) && typeof i?.data === "string" && i.data.length < 8e6,
    )
    .slice(0, 6)
    .map((i: any) => ({ type: i.type as string, data: i.data as string }));
  if (!String(b?.text || "").trim() && !images.length) return "Nothing to send";
  // What the chat is about from now on (an "ask" button on a card): null takes it away, nothing sent leaves it.
  const f = b.focus,
    focus =
      f === null
        ? null
        : typeof f?.app === "string" && typeof f.label === "string"
          ? { app: f.app.slice(0, 40), label: f.label.slice(0, 160), value: f.value }
          : undefined;
  // Code mode: the folder to work in (its full path) and how much may be done there without asking.
  const code =
    typeof b.code?.folder === "string" &&
    b.code.folder.trim() &&
    !b.code.folder.includes("\0") &&
    path.isAbsolute(b.code.folder)
      ? // ("loop", Keep going's own way of working: only for a chat that has a loop.)
        {
          folder: path.resolve(b.code.folder),
          allow: (["ask", "edits", "all", "plan"].includes(b.code.allow) ||
          (b.code.allow === "loop" && typeof b.chatId === "string" && readChat(b.chatId)?.loop)
            ? b.code.allow
            : "ask") as CodeAllow,
        }
      : undefined;
  if (b.code && !code) return "Pick a folder to work in first (its full path).";
  // Conversation mode (talk.ts): the conversation model answers, and never works in the folder itself.
  const talk = talkOf(b);
  // (The settings this browser keeps, for settings_read: a plain object, checked again where it's kept.)
  const browser =
    b.browser && typeof b.browser === "object" && !Array.isArray(b.browser)
      ? { browser: b.browser as Record<string, unknown> }
      : {};
  // (What the window shows: the app in front and what the apps' pages say they show, chat.ts Screen.)
  const screen = screenOf(b),
    seen = screen ? { screen } : {};
  // (A plain chat's mode: its terminals. Code mode's is in `code`.)
  const may = b.allow === "edits" || b.allow === "all" ? { allow: b.allow as "edits" | "all" } : {};
  if (talk)
    return {
      ...may,
      ...(typeof b.chatId === "string" && b.chatId ? { chatId: b.chatId } : {}),
      text: String(b.text || "").slice(0, 200000),
      images,
      model: String(b.model || ""),
      tools: true,
      talk,
      ...browser,
      ...seen,
    };
  return {
    ...may,
    ...browser,
    ...seen,
    ...(typeof b.chatId === "string" && b.chatId ? { chatId: b.chatId } : {}),
    text: String(b.text || "").slice(0, 200000),
    images,
    model: String(b.model || ""),
    tools: b.tools !== false,
    focus,
    research: b.research === true,
    ...(b.retry === true ? { retry: true } : {}),
    ...(Number.isInteger(b.redo) && b.redo >= 0 ? { redo: b.redo as number } : {}),
    ...(code ? { code } : {}),
  };
}
