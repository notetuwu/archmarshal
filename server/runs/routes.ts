// The routes of /api/runs: start, list, watch, follow and stop turns, and the queue of what the person sends meanwhile.
import type http from "node:http";
import crypto from "node:crypto";
import type { Queued } from "../../shared/projects";
import { runStates, stopRun, watchRun } from "./access";
import { startRun } from "./start";
import { Busy, live, pages, states } from "./state";
import { turnOf } from "./turn-of";

/** /api/runs and below. False: not one of them. */
export async function handleRuns(
  method: string,
  p: string,
  body: any,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const json = (status: number, b: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(b));
  };
  const rest = p.slice("/api/runs".length).split("/").filter(Boolean).map(decodeURIComponent);
  if (method === "GET" && !rest.length) {
    json(200, runStates());
    return true;
  }
  if (method === "POST" && !rest.length) {
    const turn = turnOf(body);
    if (typeof turn === "string") {
      json(400, { error: turn });
      return true;
    }
    try {
      json(200, { chatId: await startRun(turn) });
    } catch (e) {
      json(e instanceof Busy ? 409 : 400, { error: (e as Error).message });
    }
    return true;
  }
  if (method === "GET" && rest.length === 1 && rest[0] === "watch") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    // (First what's going on now, so a page that just opened has its dots.)
    for (const s of states.values()) if (s.state !== "idle") res.write(`data: ${JSON.stringify(s)}\n\n`);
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
  if (method === "GET" && rest.length === 2 && rest[1] === "events") {
    watchRun(rest[0], req, res);
    return true;
  }
  if (method === "POST" && rest.length === 2 && rest[1] === "stop") {
    json(200, { ok: stopRun(rest[0]) });
    return true;
  }
  // What the person sends while the chat works: queued, taken back, changed, or sent now.
  if (rest[1] === "queue" && rest.length >= 2 && rest.length <= 4) {
    const run = live.get(rest[0]);
    if (method === "PATCH" && body == null)
      body = await new Promise((done) => {
        let s = "";
        req.on("data", (c) => {
          s += c;
        });
        req.on("end", () => {
          try {
            done(JSON.parse(s));
          } catch {
            done({});
          }
        });
        req.on("error", () => done({}));
      });
    if (method === "POST" && rest.length === 2) {
      const turn = turnOf({ ...body, chatId: rest[0] });
      if (typeof turn === "string") {
        json(400, { error: turn });
        return true;
      }
      const q: Queued = {
        id: crypto.randomUUID(),
        text: turn.text,
        ...(turn.images.length ? { images: turn.images } : {}),
        at: Date.now(),
      };
      if (run) {
        run.inbox.add(q);
        json(200, q);
        return true;
      }
      // Nothing running (any more): it's simply the next turn, when the request says with which model.
      if (!turn.model) {
        json(409, { error: "This chat isn't working any more: send it as a message." });
        return true;
      }
      try {
        await startRun(turn);
        json(200, { ...q, started: true });
      } catch (e) {
        json(e instanceof Busy ? 409 : 400, { error: (e as Error).message });
      }
      return true;
    }
    const late = () => json(409, { error: "It was picked up already." });
    if (!run) {
      late();
      return true;
    }
    if (method === "DELETE" && rest.length === 3) {
      if (await run.inbox.remove(rest[2])) json(200, { ok: true });
      else late();
      return true;
    }
    if (method === "PATCH" && rest.length === 3) {
      const text = String(body?.text || "").slice(0, 200000);
      if (!text.trim()) {
        json(400, { error: "Nothing to send" });
        return true;
      }
      const q = await run.inbox.edit(rest[2], text);
      if (q) json(200, q);
      else late();
      return true;
    }
    if (method === "POST" && rest.length === 4 && rest[3] === "now") {
      const q = run.inbox.queue.find((x) => x.id === rest[2]);
      if (!q) {
        late();
        return true;
      }
      // The harness can be interrupted and goes on with what waits; any other turn is ended and a new one started with it.
      if (run.inbox.interrupt) run.inbox.interrupt();
      else {
        run.then = q;
        run.cancel.abort(new Error("Cancelled"));
      }
      json(200, { ok: true });
      return true;
    }
  }
  return false;
}
