// A recording from start to end: begun, its sound added as it comes, and its text when it stops (or it's dropped).
import crypto from "node:crypto";
import { correctNames } from "../../shared/voicetext";
import { RATE, QUIET_MS } from "./files";
import { FRAME } from "./levels";
import { thread, ready, idleTimer, model, idleSoon } from "./model";
import { gather, knownNames } from "./names";
import { pass, whole } from "./passes";
import { type Session, sessions, sofar } from "./session";

export function drop(s: Session) {
  s.ended = true;
  clearTimeout(s.timer);
  clearTimeout(s.again);
  sessions.delete(s.id);
  for (const res of s.pages) {
    try {
      res.end();
    } catch {
      /* gone */
    }
  }
  s.pages.clear();
  for (const f of s.after.splice(0)) f();
  idleSoon();
}

/** A new recording (one left behind makes way: one person, one microphone). */
export function newRecording(): Session {
  for (const old of [...sessions.values()]) if (Date.now() - old.at > 5000) drop(old);
  const s: Session = {
    id: crypto.randomBytes(12).toString("hex"),
    audio: new Float32Array(RATE * 60),
    length: 0,
    loud: [],
    settled: "",
    from: 0,
    tail: "",
    languageAt: 0,
    cuts: [],
    forced: false,
    busy: false,
    began: 0,
    stopping: false,
    ended: false,
    upTo: 0,
    pages: new Set(),
    last: "",
    at: Date.now(),
    after: [],
  };
  sessions.set(s.id, s);
  clearTimeout(idleTimer);
  void gather();
  s.timer = setInterval(() => {
    if (Date.now() - s.at > QUIET_MS) drop(s);
  }, 5000);
  model();
  return s;
}

/** Raw 16-bit samples added to it, and how loud each whole 20 ms of it is. */
export function addAudio(s: Session, raw: Buffer) {
  const n = Math.floor(raw.length / 2);
  if (s.length + n > s.audio.length) {
    const more = new Float32Array(Math.max(s.audio.length * 2, s.length + n));
    more.set(s.audio.subarray(0, s.length));
    s.audio = more;
  }
  for (let i = 0; i < n; i++) s.audio[s.length + i] = raw.readInt16LE(i * 2) / 32768;
  s.length += n;
  s.at = Date.now();
  // How loud each whole 20 ms of it is.
  for (let f = s.loud.length; (f + 1) * FRAME <= s.length; f++) {
    let sum = 0;
    for (let i = f * FRAME; i < (f + 1) * FRAME; i++) sum += s.audio[i] * s.audio[i];
    s.loud.push(Math.sqrt(sum / FRAME));
  }
}

/** Stopped: the text of it all, put right, and the recording dropped. */
export async function finish(s: Session): Promise<{ text: string; language: string }> {
  s.stopping = true;
  // The pass under way is let finish; then what's left of the tail is heard once more, as a whole.
  if (s.busy) await new Promise<void>((done) => s.after.push(done));
  if (!s.ended && !ready && s.length > RATE * 0.3) {
    // (Stopped before the model was there, the first time: waited for, since there's no text at all yet.)
    await new Promise<void>((done) => {
      const t = setInterval(() => {
        if (ready || s.ended || !thread) {
          clearInterval(t);
          done();
        }
      }, 100);
    });
    // (Being ready set a pass going for every recording: that one is waited for.)
    if (s.busy) await new Promise<void>((done) => s.after.push(done));
  }
  // The text is the whole of it heard at once: the model writes each sentence's capitals and punctuation knowing
  // what came before and after, which the pieces heard while it was spoken couldn't.
  let text: string | null = null;
  if (!s.ended && ready) text = await whole(s).catch(() => null);
  // (That failed: the pieces as heard, with what's left of the tail heard once more.)
  if (text === null && !s.ended && ready) {
    if (s.length - s.from > RATE * 0.2 && s.upTo < s.length) await pass(s);
    else if (s.length - s.from <= RATE * 0.2) s.tail = "";
  }
  if (text === null) text = sofar(s);
  text = correctNames(text, knownNames());
  drop(s);
  return { text, language: s.language === "german" ? "de" : "en" };
}
