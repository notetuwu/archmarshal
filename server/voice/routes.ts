// /api/voice and below: Settings → Voice input (the models, their downloads, the names to know) and the recordings.
import fs from "node:fs";
import type http from "node:http";
import { engines, startDownload, stopOrRemove } from "./download";
import {
  VOICE_MODEL,
  RATE,
  MOST_SECONDS,
  type VoiceEngine,
  isEngine,
  NAMES,
  VOICE,
  here,
  choose,
  engine,
  NOT_SET_UP,
} from "./files";
import { letGo, ready, loading, idleTimer, model, idleSoon } from "./model";
import { WORDS_FILE, ownWords, gather, knownNames } from "./names";
import { pass } from "./passes";
import { drop, newRecording, addAudio, finish } from "./recording";
import { sessions, sofar } from "./session";

function readRaw(req: http.IncomingMessage, most: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > most) {
        reject(new Error("Too much at once"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

/** /api/voice and below. False: not one of them. */
export async function handleVoice(
  method: string,
  p: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const json = (status: number, b: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(b));
  };
  const rest = p.slice("/api/voice".length).split("/").filter(Boolean);
  if (method === "GET" && !rest.length) {
    json(200, { model: VOICE_MODEL, ready, ...(loading !== null ? { loading } : {}), ...engines() });
    return true;
  }
  // Settings → Voice input: which model, and each one's download (started, stopped, removed).
  if (rest[0] === "engine" && rest.length === 1 && method === "PUT") {
    const b = JSON.parse((await readRaw(req, 1000)).toString("utf8") || "{}");
    const m: VoiceEngine = isEngine(b.engine) ? b.engine : "whisper";
    if (!here(m)) {
      json(400, { error: `Download ${NAMES[m]} first.` });
      return true;
    }
    choose(m);
    letGo();
    json(200, engines());
    return true;
  }
  if (isEngine(rest[0]) && rest.length === 1) {
    req.resume();
    const m: VoiceEngine = rest[0];
    if (method === "POST") {
      if (!startDownload(m)) {
        json(409, { error: "Another download is under way: wait for it, or stop it." });
        return true;
      }
      json(200, engines());
      return true;
    }
    // (A download under way is stopped, and what's done of it stays for next time; a finished one is removed.)
    if (method === "DELETE") {
      stopOrRemove(m);
      json(200, engines());
      return true;
    }
  }
  // Settings → Voice input: the person's own names and words, and the ones it knows anyway.
  if (rest[0] === "words" && rest.length === 1 && (method === "GET" || method === "PUT")) {
    if (method === "PUT") {
      const b = JSON.parse((await readRaw(req, 20_000)).toString("utf8") || "{}");
      const words = (Array.isArray(b.words) ? b.words : [])
        .filter((w: unknown) => typeof w === "string")
        .map((w: string) => w.trim())
        .filter(Boolean)
        .slice(0, 300);
      fs.mkdirSync(VOICE, { recursive: true });
      fs.writeFileSync(WORDS_FILE, JSON.stringify({ words }));
    } else req.resume();
    await gather();
    const own = new Set(ownWords().map((w) => w.toLowerCase()));
    json(200, {
      words: ownWords(),
      known: knownNames()
        .filter((n) => !own.has(n.word.toLowerCase()))
        .map((n) => n.word),
    });
    return true;
  }
  // (The pointer is on the microphone: the model is got ready, so the first words don't wait for it.)
  if (method === "GET" && rest.length === 1 && rest[0] === "warm") {
    if (!engine()) {
      json(200, { ready: false, available: false });
      return true;
    }
    clearTimeout(idleTimer);
    model();
    idleSoon();
    json(200, { ready, available: true });
    return true;
  }
  if (method === "POST" && rest.length === 1 && rest[0] === "start") {
    req.resume();
    if (!engine()) {
      json(409, { error: NOT_SET_UP, setUp: true });
      return true;
    }
    const s = newRecording();
    json(200, { id: s.id, ready });
    return true;
  }
  const s = sessions.get(rest[0] || "");
  if (!s || rest.length > 2) {
    if (rest.length) {
      req.resume();
      json(404, { error: "That recording isn't there (any more)." });
      return true;
    }
    return false;
  }
  if (method === "POST" && rest[1] === "audio") {
    const raw = await readRaw(req, RATE * 2 * 30);
    const n = Math.floor(raw.length / 2);
    // (After stop: the recording is being heard as a whole, and what comes now isn't part of it.)
    if (s.stopping) {
      json(200, { ok: true });
      return true;
    }
    if (s.length + n > RATE * MOST_SECONDS) {
      json(413, { error: "That's as long as a recording can be." });
      return true;
    }
    addAudio(s, raw);
    json(200, { ok: true });
    void pass(s);
    return true;
  }
  if (method === "GET" && rest[1] === "text") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(loading !== null ? `data: ${JSON.stringify({ loading })}\n\n` : ": listening\n\n");
    if (s.last) res.write(`data: ${JSON.stringify({ text: sofar(s), settled: s.settled })}\n\n`);
    s.pages.add(res);
    req.on("close", () => s.pages.delete(res));
    return true;
  }
  if (method === "POST" && rest[1] === "stop") {
    req.resume();
    json(200, await finish(s));
    return true;
  }
  if (method === "DELETE" && rest.length === 1) {
    drop(s);
    json(200, { ok: true });
    return true;
  }
  req.resume();
  return false;
}
