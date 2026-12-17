// The routes of /api/loop (listed in shared/loop.ts): start, watch, read, change, pause, resume, stop, say, pictures.
import fs from "node:fs";
import type http from "node:http";
import path from "node:path";
import { queueRun } from "../runs";
import { ACTIVE, dirOf } from "./base";
import { begin } from "./begin";
import { change, resume, stop } from "./control";
import { entries, entryOf, pages, save, set, tally } from "./state";

/** /api/loop/… False: not one of them. */
export async function handleLoop(
  method: string,
  p: string,
  body: any,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const json = (status: number, b: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(b));
  };
  const rest = p.slice("/api/loop".length).split("/").filter(Boolean).map(decodeURIComponent);
  if (method === "POST" && rest.length === 1 && rest[0] === "start") {
    const r = await begin(body || {});
    json(r.status, r.body);
    return true;
  }
  if (method === "GET" && rest.length === 1 && rest[0] === "watch") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    // (First the loops that are under way, so a page that just opened has them.)
    for (const e of entries.values())
      if (ACTIVE.includes(e.loop.status) || e.loop.status === "paused")
        res.write(`data: ${JSON.stringify({ chatId: e.chatId, loop: e.loop })}\n\n`);
    res.write(": ready\n\n");
    pages.add(res);
    const beat = setInterval(() => {
      try {
        res.write(": beat\n\n");
      } catch {
        /* gone */
      }
    }, 20_000);
    req.on("close", () => {
      clearInterval(beat);
      pages.delete(res);
    });
    return true;
  }
  if (!rest.length || rest.length > 3) return false;
  const e = entryOf(rest[0]);
  if (method === "GET" && rest.length === 3 && rest[1] === "shot") {
    // (A chat without a loop has pictures too, when it looked at a page.)
    const file =
      /^[\w-]{1,60}\.png$/.test(rest[2]) && /^[\w-]{6,40}$/.test(rest[0])
        ? path.join(dirOf(rest[0]), "shots", rest[2])
        : "";
    if (!file || !fs.existsSync(file)) {
      json(404, { error: "That picture isn't there (anymore)." });
      return true;
    }
    res
      .writeHead(200, { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" })
      .end(fs.readFileSync(file));
    return true;
  }
  if (!e) {
    json(404, { error: "That chat has no loop." });
    return true;
  }
  const L = e.loop;
  if (method === "GET" && rest.length === 1) {
    tally(e);
    json(200, L);
    return true;
  }
  if (method === "PATCH" && rest.length === 1) {
    const wrong = change(e, body || {});
    json(wrong ? 400 : 200, wrong ? { error: wrong } : L);
    return true;
  }
  if (method !== "POST" || rest.length !== 2) return false;
  if (rest[1] === "pause") {
    // (The step that runs is let finish: until then it says `pausing`. One that only waits is paused at once.)
    if (ACTIVE.includes(L.status)) {
      if (e.driving && L.status !== "holding") {
        L.pausing = true;
        save(e);
      } else {
        e.ctrl?.abort();
        set(e, "paused");
      }
    }
    json(200, L);
    return true;
  }
  if (rest[1] === "resume") {
    const wrong = resume(e, body || {});
    json(wrong ? 409 : 200, wrong ? { error: wrong } : L);
    return true;
  }
  if (rest[1] === "stop") {
    await stop(e);
    json(200, L);
    return true;
  }
  if (rest[1] === "say") {
    const text = String(body?.text || "")
      .trim()
      .slice(0, 20_000);
    if (!text) {
      json(400, { error: "Nothing to say." });
      return true;
    }
    // (While the builder works it reads the note at its next break, as any message; otherwise with its next round.)
    if (!(L.status === "building" || L.status === "waiting") || !queueRun(e.chatId, text)) {
      e.mine.says.push(text);
      e.mine.says.splice(0, Math.max(0, e.mine.says.length - 20));
      save(e);
    }
    json(200, { ok: true });
    return true;
  }
  return false;
}
