// The index of the chats: each one's ChatInfo (chat-info.ts) in memory, so listing the chats, the projects' left bar
// and the tools don't read and parse every chat file (some are megabytes of tool output) on each request.
// Built on first use, reading each file once; kept up to date by writeChat and deleteChat (this server is the only
// writer); a file written or removed by anything else is noticed by a look at the folder (names, times, sizes) at most
// once every CHECK_MS while the index is asked. Only the infos are kept, and the words of the chats once searched.
import fs from "node:fs";
import type { Chat } from "../../shared/types";
import { type ChatInfo, infoOf, textsOf } from "./chat-info";
import { CHATS, chatFile } from "./paths";

/** How often, at most, the folder is looked at for changes made outside this server. */
export const CHECK_MS = 1000;

interface Entry {
  /** null: the file couldn't be read as a chat (it's skipped until it changes). */
  info: ChatInfo | null;
  mtime: number;
  size: number;
  /** The words of its messages, once a search needed them. */
  texts?: string[];
}
const entries = new Map<string, Entry>();
let checkedAt = 0,
  sorted: ChatInfo[] | null = null;

const idOf = (name: string) => (name.endsWith(".json") && chatFile(name.slice(0, -5)) ? name.slice(0, -5) : null);
const stat = (f: string) => {
  try {
    return fs.statSync(f);
  } catch {
    return null;
  }
};

/** Reads one chat file into the index (or drops it, when it's gone). */
function load(id: string, st = stat(chatFile(id)!)): Entry | null {
  sorted = null;
  if (!st) {
    entries.delete(id);
    return null;
  }
  let info: ChatInfo | null = null;
  try {
    info = infoOf(JSON.parse(fs.readFileSync(chatFile(id)!, "utf8")));
  } catch {
    /* not a chat (half written, or broken) */
  }
  const e: Entry = { info, mtime: st.mtimeMs, size: st.size };
  entries.set(id, e);
  return e;
}

/** Brings the index up to date with the folder: new, changed and removed files. */
function check() {
  const now = Date.now();
  if (checkedAt && now - checkedAt < CHECK_MS) return;
  checkedAt = now;
  let names: string[] = [];
  try {
    names = fs.readdirSync(CHATS);
  } catch {
    /* no chats yet */
  }
  const seen = new Set<string>();
  for (const name of names) {
    const id = idOf(name);
    if (!id) continue;
    seen.add(id);
    const st = stat(chatFile(id)!),
      e = entries.get(id);
    if (!e || !st || e.mtime !== st.mtimeMs || e.size !== st.size) load(id, st);
  }
  for (const id of entries.keys())
    if (!seen.has(id)) {
      entries.delete(id);
      sorted = null;
    }
}

/** Every chat's info, newest first. Don't change what it returns. */
export function chatInfos(): ChatInfo[] {
  check();
  return (sorted ??= [...entries.values()]
    .flatMap((e) => (e.info ? [e.info] : []))
    .sort((a, b) => b.updatedAt - a.updatedAt));
}

/** One chat's info; null when there's no such chat. */
export function chatInfo(id: string): ChatInfo | null {
  check();
  const e = entries.get(id);
  if (e) return e.info;
  // (A file that appeared since the last look.)
  return chatFile(id) ? load(id)?.info || null : null;
}

/** The words of each of a chat's messages, for searching (read from its file once, then kept). */
export function chatTexts(id: string): string[] {
  const e = entries.get(id);
  if (!e?.info) return [];
  if (!e.texts)
    try {
      e.texts = textsOf(JSON.parse(fs.readFileSync(chatFile(id)!, "utf8")));
    } catch {
      e.texts = [];
    }
  return e.texts;
}

/** writeChat has just written this chat. */
export function noteWritten(chat: Chat) {
  const st = stat(chatFile(chat.id)!);
  if (!st) return;
  const was = entries.get(chat.id);
  entries.set(chat.id, {
    info: infoOf(chat),
    mtime: st.mtimeMs,
    size: st.size,
    ...(was?.texts ? { texts: textsOf(chat) } : {}),
  });
  sorted = null;
}

/** deleteChat has just removed this chat. */
export function noteDeleted(id: string) {
  if (entries.delete(id)) sorted = null;
}
