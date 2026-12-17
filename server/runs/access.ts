// What other parts of the server ask of the runs: what a chat is doing, its last answer, a note, stop, watch.
import type http from "node:http";
import crypto from "node:crypto";
import type { ChatRun } from "../../shared/projects";
import type { CodeStep } from "../../shared/code";
import { eventForPage } from "../../shared/step-cut";
import type { ChatEvent } from "../../shared/types";
import { readChat } from "../store";
import { keep } from "./events";
import { live, queued, states, tell } from "./state";

/** A chat at work changed the projects (made or renamed one, server/own/projects.ts): said as what it's doing, which
 *  every page hears, and a page reads the list of projects again whenever it hears something (the left bar). */
export function projectsChanged(chatId: string, doing: string) {
  const s = states.get(chatId);
  if (s && (s.state === "working" || s.state === "waiting")) tell(chatId, { doing });
}

/** Something only the pages that follow this chat's turn right now are told (a chat takes the person somewhere,
 *  own/chats.ts go_to): not kept, so a page that comes later never gets it. How many pages got it. */
export function toPage(chatId: string, ev: ChatEvent): number {
  const run = live.get(chatId);
  if (!run) return 0;
  for (const w of run.watchers) w(ev);
  return run.watchers.size;
}

/** The turn that runs now in this chat is the person's own message: not one from another chat, news of a task, or a
 *  round of Keep going. False when nothing runs. */
export function turnByPerson(chatId: string): boolean {
  const run = live.get(chatId);
  return !!run && !run.req.from && !run.req.talk?.news;
}

/** An event for the pages that follow a chat's running turn, kept with its others (one of Archmarshal's own tools
 *  sets a setting the browser keeps, server/own/settings/). False: no turn of that chat runs. */
export function tellTurn(chatId: string, ev: ChatEvent): boolean {
  const run = live.get(chatId);
  if (!run) return false;
  keep(run.events, ev);
  for (const w of run.watchers) w(ev);
  return true;
}

/** A step of the turn that runs now in that chat, as it stands (whole), by its id. */
export function liveStep(chatId: string, id: string): CodeStep | undefined {
  const ev = live.get(chatId)?.events.findLast((e) => e.type === "code" && e.part.id === id);
  return ev?.type === "code" ? ev.part : undefined;
}

/** What each chat that has run is doing. */
export function runStates(): ChatRun[] {
  return [...states.values()];
}

/** Waits until that chat's running turn is through (and the messages that wait behind it); its final answer's text. */
export async function runDone(chatId: string, signal?: AbortSignal): Promise<string> {
  const stopped = new Promise<void>((done) => signal?.addEventListener("abort", () => done(), { once: true }));
  while (!signal?.aborted && (live.has(chatId) || queued.has(chatId)))
    await Promise.race([live.get(chatId)?.over ?? new Promise((r) => setTimeout(r, 50)), stopped]);
  return lastAnswer(chatId);
}

/** A chat's last answer: what it wrote last (after its last step), or why it stopped. */
export function lastAnswer(chatId: string): string {
  const s = states.get(chatId);
  const reply = readChat(chatId)?.messages.findLast((m) => m.role === "assistant");
  const texts = (reply?.parts || []).flatMap((p) => (p.type === "text" && p.text.trim() ? [p.text.trim()] : []));
  const text = texts.at(-1) || "";
  if (s?.state === "error")
    return `${text ? `${text}\n\n` : ""}(This chat stopped with an error: ${s.doing || "unknown"})`;
  return text || "(It ended without writing an answer.)";
}

/** A note for a chat that is working, as if the person had sent it meanwhile (the loop's "say"): the model reads it at
 *  its next break. False: it isn't working. */
export function queueRun(chatId: string, text: string): boolean {
  const run = live.get(chatId);
  if (!run) return false;
  run.inbox.add({ id: crypto.randomUUID(), text, at: Date.now() });
  return true;
}

/** Stops a chat's turn. What the person had waiting behind it stays, and the next of those starts; messages from other
 *  chats that waited are dropped (the person said stop: chats don't go on calling each other). False: it wasn't working. */
export function stopRun(chatId: string): boolean {
  queued.delete(chatId);
  const run = live.get(chatId);
  if (!run) return false;
  run.stopped = true;
  run.cancel.abort(new Error("Cancelled"));
  return true;
}

/** Gives a page the events of the turn that runs now, from its start, then live; ends with it. Nothing runs: "done". */
export function watchRun(chatId: string, req: http.IncomingMessage, res: http.ServerResponse) {
  if (!res.headersSent)
    res.writeHead(200, {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    });
  // (Its steps' long outputs cut, as in the chat a page reads: a step asks for them in full when it's opened.)
  const write = (ev: ChatEvent) => {
    try {
      res.write(`${JSON.stringify(eventForPage(ev))}\n`);
    } catch {
      /* the page is gone */
    }
  };
  const run = live.get(chatId);
  if (!run) {
    write({ type: "done" });
    return void res.end();
  }
  for (const ev of run.events) write(ev);
  if (run.events.some((e) => e.type === "done" || e.type === "error")) return void res.end();
  const watcher = (ev: ChatEvent) => {
    write(ev);
    if (ev.type === "done" || ev.type === "error") {
      run.watchers.delete(watcher);
      res.end();
    }
  };
  run.watchers.add(watcher);
  req.on("close", () => run.watchers.delete(watcher));
  res.on("close", () => run.watchers.delete(watcher));
}
