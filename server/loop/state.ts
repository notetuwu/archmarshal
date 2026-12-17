// The loops this server knows, and the one place their state changes: read, saved into the chat (and told to the
// pages that watch), its status set, what it's doing said.
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import type { LoopRound, LoopStatus } from "../../shared/loop";
import { readChat, writeChat } from "../store";
import { ACTIVE, cutTo, dirOf, Failed, WORKING, type Entry, type Mine } from "./base";

export const entries = new Map<string, Entry>();
export const pages = new Set<http.ServerResponse>();

// ---- The state ---------------------------------------------------------------------------------------------------------

export function readMine(chatId: string): Mine {
  let m: any = null;
  try {
    m = JSON.parse(fs.readFileSync(path.join(dirOf(chatId), "state.json"), "utf8"));
  } catch {
    /* none yet */
  }
  return { model: "", says: [], claims: {}, opens: [], ...(m && typeof m === "object" ? m : {}) };
}

/** The loop of a chat, or null when it has none. */
export function entryOf(chatId: string): Entry | null {
  const had = entries.get(chatId);
  if (had) return had;
  const chat = readChat(String(chatId));
  if (!chat?.loop) return null;
  const e: Entry = { chatId: chat.id, loop: chat.loop, mine: readMine(chat.id), driving: false, workSince: 0 };
  entries.set(chat.id, e);
  return e;
}

/** The minutes of work up to now are added. */
export function tally(e: Entry) {
  const now = Date.now();
  if (e.workSince) {
    e.loop.workedMinutes = Math.round((e.loop.workedMinutes + (now - e.workSince) / 60_000) * 1000) / 1000;
    e.workSince = now;
  }
}

/** Writes the loop into its chat (the chat's turn keeps what's on disk: server/chat/) and tells who watches. */
export function save(e: Entry) {
  tally(e);
  const chat = readChat(e.chatId);
  if (!chat) return;
  chat.loop = e.loop;
  if (e.loop.quiet) chat.quiet = true;
  else delete chat.quiet;
  writeChat(chat);
  try {
    fs.mkdirSync(dirOf(e.chatId), { recursive: true });
    fs.writeFileSync(path.join(dirOf(e.chatId), "state.json"), JSON.stringify(e.mine));
  } catch {
    /* the disk is full: the chat has the state that matters */
  }
  const line = `data: ${JSON.stringify({ chatId: e.chatId, loop: e.loop })}\n\n`;
  for (const res of pages) {
    try {
      res.write(line);
    } catch {
      pages.delete(res);
    }
  }
}

export function set(e: Entry, status: LoopStatus, why?: string) {
  const L = e.loop;
  if (L.status === status && (L.why || "") === (why || "")) return;
  tally(e);
  L.status = status;
  if (why) L.why = why;
  else delete L.why;
  e.workSince = e.driving && WORKING.includes(status) ? Date.now() : 0;
  if (ACTIVE.includes(status) || status === "paused") delete L.endedAt;
  else {
    L.endedAt = Date.now();
    delete L.pausing;
    delete L.doing;
  }
  save(e);
}

/** What it is doing right now, in a sentence, for the page. */
export function doing(e: Entry, text: string) {
  if (e.loop.doing === text) return;
  e.loop.doing = text;
  save(e);
}
/** The first item that's still open, shortly: what a round is mostly about. */
export const openItem = (e: Entry) => {
  const i = e.loop.items.find((x) => x.state === "open");
  return i ? cutTo(i.text.replace(/[.!]$/, ""), 80) : "";
};

/** Why a round didn't go as usual: added to what it says already. */
export function note(r: LoopRound, text: string) {
  if (!r.note?.includes(text)) r.note = cutTo(r.note ? `${r.note}; ${text}` : text, 500);
}

/** The chat's place, as long as it's there to work in. */
export function placeOf(e: Entry): string {
  const chat = readChat(e.chatId);
  if (!chat) throw new Failed("Its chat was deleted.");
  if (chat.place?.ended)
    throw new Failed(
      chat.place.ended === "merged"
        ? "Its work was brought into the project, so its separate copy is gone. Start a new one to go on."
        : "Its separate copy was discarded.",
    );
  const folder = chat.place?.path || "";
  if (chat.place?.kind !== "worktree" || !folder || !fs.existsSync(folder))
    throw new Failed("Its separate copy of the project isn't there any more.");
  return folder;
}
