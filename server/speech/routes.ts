// The routes of reading aloud: what's picked, the downloads, the voices, and a text said as WAV.
import type http from "node:http";
import { isKokoroVoice } from "../kokoro";
import { fetchingEngine } from "../voice";
import { download, fetchSpeech, state, stopOrRemove } from "./download";
import { clampRate, prefs, writePrefs } from "./prefs";
import { wav } from "./sound";
import { NOT_SET_UP, synthesize } from "./synthesize";
import { isVoice, kokoroReady, MOST_CHARS, ready, superReady, VOICES } from "./voices";

function readBody(req: http.IncomingMessage, most: number): Promise<any> {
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
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        resolve({});
      }
    });
    req.on("error", reject);
  });
}

/** /api/voice/speech, /supertonic, /voices and /speak. False: not one of them. */
export async function handleSpeech(
  method: string,
  p: string,
  req: http.IncomingMessage,
  res: http.ServerResponse,
): Promise<boolean> {
  const json = (status: number, b: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" }).end(JSON.stringify(b));
  };
  const what = p.slice("/api/voice/".length);
  if (what === "speech") {
    if (method === "GET") {
      json(200, state());
      return true;
    }
    if (method === "PUT") {
      const b = await readBody(req, 2000),
        now = prefs();
      if (b.voiceDe !== undefined && !isVoice(b.voiceDe)) {
        json(400, { error: "German is read by a Supertonic voice (F1 to F5, M1 to M5): Kokoro has no German." });
        return true;
      }
      // (German kept as it was read: picking English's voice doesn't change it.)
      const de = b.voiceDe ?? now.voiceDe ?? (isVoice(now.voice) ? now.voice : undefined);
      const voice = isVoice(b.voice) || isKokoroVoice(b.voice) ? b.voice : undefined;
      writePrefs({
        voice: voice || now.voice,
        ...(de ? { voiceDe: de } : {}),
        picked: now.picked || !!voice,
        rate: b.rate === undefined ? now.rate : clampRate(b.rate),
        auto: typeof b.auto === "boolean" ? b.auto : now.auto,
      });
      json(200, state());
      return true;
    }
  }
  if (what === "supertonic" || what === "kokoro") {
    req.resume();
    if (method === "POST") {
      if (fetchingEngine() && !(download && !download.error)) {
        json(409, { error: "Voice input's download is fetching the voice engine: wait for it, then try again." });
        return true;
      }
      if (download && !download.error && download.model !== what) {
        json(409, { error: "Another download is under way: wait for it, or stop it." });
        return true;
      }
      if (!download || download.error) void fetchSpeech(what);
      json(200, state());
      return true;
    }
    if (method === "DELETE") {
      // (A download under way is stopped, and what's whole of it stays for next time; a finished one is removed.)
      stopOrRemove(what);
      json(200, state());
      return true;
    }
  }
  if (what === "voices" && method === "GET") {
    const s = superReady(),
      k = kokoroReady();
    json(
      200,
      VOICES.map((v) => ({ ...v, installed: v.engine === "kokoro" ? k : s })),
    );
    return true;
  }
  if (what === "speak" && method === "POST") {
    let b: any;
    try {
      b = await readBody(req, MOST_CHARS * 4 + 1000);
    } catch {
      json(413, { error: `At most ${MOST_CHARS} characters at once.` });
      return true;
    }
    const text = String(b.text || "").trim();
    if (!ready()) {
      json(409, { error: NOT_SET_UP, setUp: true });
      return true;
    }
    if (!text) {
      json(400, { error: "Nothing to say." });
      return true;
    }
    if (text.length > MOST_CHARS) {
      json(413, { error: `At most ${MOST_CHARS} characters at once.` });
      return true;
    }
    const p = prefs();
    let gone = false;
    res.on("close", () => {
      gone = true;
    });
    try {
      const r = await synthesize(
        text,
        isVoice(b.voice) || isKokoroVoice(b.voice) ? b.voice : undefined,
        b.rate === undefined ? p.rate : clampRate(b.rate),
        () => gone,
        b.lang === "de" || b.lang === "en" ? b.lang : undefined,
      );
      // (The page may have stopped listening meanwhile: then there's no one to send it to.)
      if (gone) return true;
      res
        .writeHead(200, {
          "Content-Type": "audio/wav",
          "Cache-Control": "no-store",
          "X-Speech-Ms": String(r.ms),
          "X-Speech-Voice": r.voices.join(","),
        })
        .end(wav(r.pcm, r.rate));
    } catch (e) {
      if (!gone) json(500, { error: (e as Error).message });
    }
    return true;
  }
  return false;
}
