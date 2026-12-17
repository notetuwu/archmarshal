// Conversation mode's microphone when it listens all the time (Talk.tsx): it stays open, hears when the person starts
// and stops talking, and hands each thing they say to the server's recogniser (server/voice.ts) as a recording of its
// own: the same recordings the message box's microphone makes, so the sound never leaves this computer.
//
// Telling talk from everything else, in frames of 20 ms at 16 kHz:
//   - loud enough: above the room's own level (followed as it changes: down at once, up slowly) by a margin, and above
//     a least level that is low enough for a quiet microphone;
//   - speech, by a voice activity model run in the page (vad.ts: Silero VAD, worked out in plain code, its numbers
//     fetched when the microphone opens): every 32 ms, how likely that is someone speaking. Its last three pieces
//     (96 ms) all speech, and some of the last 200 ms loud. Stricter while a reply is being spoken (`strict`): four
//     pieces, more of 240 ms loud, a larger margin. A fan, typing, a click, a knock, a door, breathing don't start it
//     (measured: noise that started the plain rule 2 to 15 times a minute starts it none), a voice under a loud fan
//     does, and sooner;
//   - without the model (its numbers couldn't be fetched): voiced, the frame repeating itself at a voice's pitch, 80 to
//     400 Hz (normalised autocorrelation), most of the last 200 ms loud and some of it voiced.
// Half a second from before that moment goes along, so the first word isn't cut. What starts this way is only
// "maybe talk" until the recogniser's text has a word that isn't the reply's own (`echo`), or there has been over a
// second of speech; a maybe that ends is dropped (`nothing`). The recording runs until the person has been quiet for a
// while (by the model: typing or a fan going on doesn't keep it open), and how long depends on what was heard so far
// (endAfter): shorter after a whole sentence, longer after a fragment or a trailing "and".
//
// The model can't tell the reply's own voice coming back through the microphone from the person's: the browser's echo
// canceller, the larger margin while it speaks, and the recogniser's words (`echo`) do that.
import { GOES_ON } from "../../shared/voicetext";
import { MIC, RATE, TAP, downTo16k, micRefused } from "./Voice";
import i18n from "i18next";
import { Vad, VAD_NUMBERS, fromHalf } from "./vad";
import { type Events, sharedEvents } from "../sharedEvents";

export type Hearing = "opening" | "listening" | "hearing" | "error";
export interface ListenHooks {
  /** What the microphone is doing; with "error", what's wrong and what would put it right. */
  state(s: Hearing, note?: string, fix?: "settings" | "retry"): void;
  /** How far above the room's own level it is now, 0..1 (about every 40 ms). */
  level(v: number): void;
  /** Maybe talk began: what's being said is held. */
  start(): void;
  /** It is talk (a word was heard, or it went on long enough): `text` so far. */
  sure(text: string): void;
  /** What's been heard so far, as it changes. */
  text(text: string): void;
  /** It wasn't talk after all (no words, or only the reply's own). */
  nothing(): void;
  /** Being turned into text (the end of it was heard): true, then false when `said` or `nothing` has come. */
  wrapping(on: boolean): void;
  /** What was said, in the end. */
  said(text: string): void;
}
export interface ListenOpts {
  /** A reply is being spoken: be stricter. */
  strict(): boolean;
  /** How long it waits for more, as a factor (1: Normal). */
  patience?(): number;
  /** Hear nothing now ("Don't listen while it speaks", while it speaks). */
  deaf(): boolean;
  /** Whether this text is the reply's own words coming back through the microphone. */
  echo(text: string): boolean;
}

const FRAME = RATE / 50,
  KEEP = 25,
  SEND_FRAMES = 12,
  MOST_FRAMES = 50 * 90;
/** How loud talk must be above the room (as a factor of its level), and the least it must be anyway. */
const MARGIN = 3.2,
  MARGIN_STRICT = 4.5,
  LEAST = 0.0012;
/** Voiced: the frame's autocorrelation at some pitch lag reaches this (the plain rule, while the model isn't there). */
const VOICED = 0.5;
/** The voice activity model's word on a piece: speech from this on; still talk (for the end of it) from this on. */
const SPEECH = 0.5,
  STILL = 0.3;
/** A maybe ends (nothing) after this many quiet frames; one that goes on this long is talk without words. */
const MAYBE_QUIET = 20,
  SURE_FRAMES = 60;
/** A maybe with this many frames of speech (by the model) is heard out when it ends, not dropped. */
const SHORT_SPEECH = 8;

/** How long a quiet spell ends what's said, by what was heard so far (ms). `patience` stretches it (the person's
 *  choice: 1 is Normal). Someone who has been describing something at length stops to think between sentences, so a
 *  long one is given longer. */
export function endAfter(text: string, patience = 1): number {
  return Math.round(endBase(text) * patience);
}
function endBase(text: string): number {
  const t = text.trim();
  if (!t) return 1200;
  const words = t.split(/\s+/),
    last = words[words.length - 1].toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  // (After a word that means more is coming, GOES_ON: "I think we should", "I was thinking about". The model puts a full
  // stop after it all the same, so that isn't taken for the end; a question mark is.)
  if (/(,|;|:|…|\.\.\.|-)$/.test(t) || (GOES_ON.has(last) && !/[?!]["')\]]*$/.test(t))) return 2500;
  if (/[.!?]["')\]]*$/.test(t)) return words.length <= 2 ? 1000 : words.length >= 25 ? 1400 : 950;
  return words.length <= 3 ? 1500 : 1400;
}
/** Text that is no words at all, or only a sound ("Hm.", "Uh"). */
export const noWords = (t: string) =>
  !/\p{L}{2,}/u.test(t) || /^\s*(h+m+|m+h+m+|u+h+m*|u+m+|ä+h+m*|e+h+|a+h+|o+h+)[.!?,…\s]*$/iu.test(t);

/** For testing: what it did, when (localStorage "talk-log" set: window.__talkLog). */
declare global {
  interface Window {
    __talkLog?: { t: number; a: number; ev: string; x?: string }[];
  }
}
let logOn = false;
try {
  logOn = !!localStorage.getItem("talk-log");
} catch {
  /* none */
}
const pending: { t: number; a: number; ev: string; x?: string }[] = [];
let flushing = 0;
/** What conversation mode did, when: kept on this computer in the data folder's logs (talk.log), so a fault can be
 *  read afterwards. It holds what was heard, as text; nothing leaves the computer. */
export function talkLog(ev: string, x?: string, a = 0) {
  const row = { t: Date.now(), a, ev, ...(x ? { x } : {}) };
  if (logOn) (window.__talkLog ||= []).push(row);
  pending.push(row);
  if (!flushing)
    flushing = window.setTimeout(() => {
      flushing = 0;
      const rows = pending.splice(0);
      fetch("/api/talk/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rows }),
        keepalive: true,
      }).catch(() => {});
    }, 800);
}

const api = (path: string, init?: RequestInit) => fetch(`/api/voice${path}`, init);

/** The voice activity model's numbers (vad.ts), fetched once for the page; null when they can't be had (the plain rule
 *  decides alone then). `vadFile.get` is what fetches them (a test gives them from a file). */
export const vadFile = {
  get: async (): Promise<ArrayBuffer> => {
    const r = await fetch("/voice/silero-vad-16k.f16");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.arrayBuffer();
  },
};
let numbers: Promise<Float32Array | null> | null = null;
const vadNumbers = () =>
  (numbers ||= vadFile
    .get()
    .then((b) => {
      const n = fromHalf(b);
      if (n.length !== VAD_NUMBERS) throw new Error("not the model");
      return n;
    })
    .catch((e) => {
      talkLog("vad", `The voice activity model couldn't be had (${(e as Error).message}): the plain rule decides.`);
      numbers = null;
      return null;
    }));

interface Utterance {
  id: string;
  events?: Events;
  pending: Int16Array[];
  sending: Promise<unknown>;
  text: string;
  sure: boolean;
  frames: number;
  speech: number;
  voiced: number;
  quiet: number;
  gone: boolean;
  strict: boolean;
}

export class Listener {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private closed = false;
  /** Frames heard since it opened (the clock everything here goes by: it keeps time with a page in the background). */
  private n = 0;
  private floor = 0;
  private peak = 0;
  private recent: { loud: boolean; voiced: boolean }[] = [];
  /** The voice activity model (null until its numbers are here), the 16 kHz sound waiting for its next 512, and what
   *  it said for the last pieces (newest last). */
  private vad: Vad | null = null;
  private piece = new Float32Array(512);
  private filled = 0;
  private probs: number[] = [];
  private before: Int16Array[] = [];
  private carry: Int16Array = new Int16Array(0);
  private tail = new Float32Array(FRAME * 2);
  private utt: Utterance | null = null;
  /** Ends are turned into text one after the other, so what was said comes in the order it was said. */
  private line: Promise<unknown> = Promise.resolve();
  constructor(
    private hooks: ListenHooks,
    private opts: ListenOpts,
  ) {}

  /** Seconds of sound heard since it opened. */
  get at() {
    return this.n / 50;
  }

  async open() {
    this.hooks.state("opening");
    // (The page's sound is made now, while the click that opened it still counts as the person's.)
    let ctx: AudioContext;
    try {
      ctx = this.ctx = new AudioContext();
    } catch (e) {
      return this.fail(i18n.t("voice:listen.soundError", { error: (e as Error).message }));
    }
    if (!navigator.mediaDevices?.getUserMedia) return this.fail(i18n.t("voice:input.noMicApi"));
    // (Not answered: the browser has as many connections open to the server as it allows, three for each of
    // Archmarshal's pages, and makes this one wait; said rather than "Opening…" for ever.)
    const set = (await Promise.race([
      api("").then(
        (x) => x.json(),
        () => null,
      ),
      new Promise((r) => setTimeout(() => r("late"), 6000)),
    ])) as { available?: boolean } | "late" | null;
    if (this.closed) return;
    if (set === "late") return this.fail(i18n.t("voice:listen.serverLate"), "retry");
    if (set?.available === false) return this.fail(i18n.t("voice:input.notInstalled"), "settings");
    void api("/warm").catch(() => {});
    void vadNumbers().then((n) => {
      if (n && !this.closed) {
        this.vad = new Vad(n);
        talkLog("vad", "the voice activity model hears");
      }
    });
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: MIC });
    } catch (e) {
      return this.fail(micRefused(e), "retry");
    }
    if (this.closed) {
      for (const t of this.stream.getTracks()) t.stop();
      return;
    }
    try {
      if (ctx.state === "suspended")
        await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1000))]);
      const url = URL.createObjectURL(new Blob([TAP], { type: "text/javascript" }));
      await ctx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      if (this.closed) return;
      const src = ctx.createMediaStreamSource(this.stream);
      const tap = new AudioWorkletNode(ctx, "tap", {
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: "explicit",
      });
      const down = downTo16k(ctx.sampleRate);
      tap.port.onmessage = (e) => {
        if (!this.closed) this.take(down([e.data as Float32Array]));
      };
      src.connect(tap);
      // (The microphone was taken away: unplugged, or the system's privacy switch.)
      for (const t of this.stream.getAudioTracks())
        t.onended = () => {
          if (!this.closed) this.fail(i18n.t("voice:listen.micGone"), "retry");
        };
      talkLog("open", `${ctx.sampleRate} Hz, ${this.stream.getAudioTracks()[0]?.label || "?"}`);
      this.hooks.state("listening");
    } catch (e) {
      this.fail(i18n.t("voice:listen.listenError", { error: (e as Error).message }), "retry");
    }
  }

  /** Closes the microphone (the browser's recording sign goes off), and drops what was being heard. */
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const t of this.stream?.getTracks() || []) t.stop();
    void this.ctx?.close().catch(() => {});
    this.drop();
  }

  /** The microphone the browser picked, as it names it. */
  get device() {
    return this.stream?.getAudioTracks()[0]?.label || "";
  }

  private fail(note: string, fix?: "settings" | "retry") {
    talkLog("fail", note);
    this.close();
    this.hooks.state("error", note, fix);
  }

  /** New sound (16 kHz): cut into frames. */
  private take(pcm: Int16Array) {
    let all = pcm;
    if (this.carry.length) {
      all = new Int16Array(this.carry.length + pcm.length);
      all.set(this.carry);
      all.set(pcm, this.carry.length);
    }
    let i = 0;
    for (; i + FRAME <= all.length; i += FRAME) this.frame(all.slice(i, i + FRAME));
    this.carry = all.slice(i);
  }

  private frame(f: Int16Array) {
    this.n++;
    // How loud (without its average, so a microphone's offset doesn't count), and whether it's voiced.
    let mean = 0;
    for (let i = 0; i < FRAME; i++) mean += f[i];
    mean /= FRAME;
    let sum = 0;
    this.tail.copyWithin(0, FRAME);
    for (let i = 0; i < FRAME; i++) {
      const v = (f[i] - mean) / 32768;
      this.tail[FRAME + i] = v;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / FRAME);
    if (this.vad) this.hear(this.tail.subarray(FRAME));
    this.peak = Math.max(this.peak, rms);
    if (this.n === 100 && this.peak === 0) {
      this.fail(i18n.t("voice:input.silent"), "retry");
      return;
    }
    // The room's own level: followed down at once, up slowly (about ten seconds to double), not while someone talks.
    if (!this.floor) this.floor = Math.max(rms, 0.0002);
    else if (rms < this.floor) this.floor += (rms - this.floor) * 0.3;
    else if (!this.utt) this.floor = Math.min(this.floor * 1.0035, Math.max(this.floor, rms));
    this.floor = Math.max(this.floor, 0.0002);
    const strict = this.opts.strict(),
      deaf = this.opts.deaf();
    const loud = rms > Math.max(this.floor * (strict ? MARGIN_STRICT : MARGIN), LEAST);
    // Speech: by the model when it's here (what it said of the last 32 ms), else voiced by the plain rule. Still talk,
    // for the end of it: by the model a lower bar (a soft ending); without it, loud is enough.
    const p = this.probs.length ? this.probs[this.probs.length - 1] : 0;
    const voiced = loud && (this.vad ? p >= SPEECH : this.voiced());
    const heard = loud && (!this.vad || p >= STILL);
    if (this.n % 2 === 0) this.hooks.level(deaf ? 0 : Math.max(0, Math.min(1, Math.log10(rms / this.floor) / 1.5)));
    this.recent.push({ loud, voiced });
    if (this.recent.length > 14) this.recent.shift();
    this.before.push(f);
    if (this.before.length > KEEP) this.before.shift();
    const u = this.utt;
    if (!u) {
      if (deaf) return;
      const look = this.recent.slice(strict ? -12 : -10),
        l = look.filter((x) => x.loud).length,
        v = look.filter((x) => x.voiced).length;
      if (this.vad) {
        // The model's last pieces all speech (96 ms; 128 ms while a reply is spoken), and loud enough above the room
        // for some of the last 200 ms (240 ms).
        const k = strict ? 4 : 3,
          last = this.probs.slice(-k);
        if (loud && last.length === k && last.every((x) => x >= SPEECH) && l >= (strict ? 6 : 4)) this.begin();
      } else if (loud && (strict ? l >= 9 && v >= 5 : l >= 7 && v >= 3)) this.begin();
      return;
    }
    u.frames++;
    u.pending.push(f);
    if (heard) {
      u.quiet = 0;
      if (this.vad ? voiced : loud) u.speech++;
    } else u.quiet++;
    if (voiced) u.voiced++;
    if (strict) u.strict = true;
    if (u.pending.length >= SEND_FRAMES) this.send(u);
    if (!u.sure && ((u.speech >= SURE_FRAMES && !this.opts.echo(u.text)) || (voiced && u.text && this.talk(u, u.text))))
      this.confirm(u);
    if (!u.sure) {
      if (u.quiet < MAYBE_QUIET) return;
      // A maybe that ended: with the model, one that was speech for a while is heard out by the recogniser (a short
      // "Wait." or "What's up?" is over before its words come back, and was dropped); else it's dropped.
      if (this.vad && u.voiced >= SHORT_SPEECH) this.end(u);
      else {
        talkLog("nothing", u.text, this.at);
        this.drop();
        this.hooks.nothing();
      }
      return;
    }
    if (u.quiet * 20 >= endAfter(u.text, this.opts.patience?.() ?? 1) || u.frames >= MOST_FRAMES) this.end(u);
  }

  /** The voice activity model hears the frame's sound: every 512 samples, how likely it's speech. */
  private hear(x: Float32Array) {
    let at = 0;
    while (at < x.length) {
      const n = Math.min(512 - this.filled, x.length - at);
      this.piece.set(x.subarray(at, at + n), this.filled);
      this.filled += n;
      at += n;
      if (this.filled === 512) {
        this.filled = 0;
        this.probs.push(this.vad!.step(this.piece));
        if (this.probs.length > 8) this.probs.shift();
      }
    }
  }

  /** Whether the last 40 ms repeat themselves at a voice's pitch. */
  private voiced(): boolean {
    const x = this.tail,
      n = x.length;
    let best = 0;
    for (let lag = 40; lag <= 200; lag += 2) {
      let xy = 0,
        xx = 0,
        yy = 0;
      for (let i = 0; i + lag < n; i += 2) {
        const a = x[i],
          b = x[i + lag];
        xy += a * b;
        xx += a * a;
        yy += b * b;
      }
      const r = xx && yy ? xy / Math.sqrt(xx * yy) : 0;
      if (r > best) {
        best = r;
        if (best >= VOICED) return true;
      }
    }
    return false;
  }

  /** Maybe talk: a recording begins, with what came just before. */
  private begin() {
    const u: Utterance = {
      id: "",
      pending: this.before.splice(0),
      sending: Promise.resolve(),
      text: "",
      sure: false,
      frames: 0,
      speech: this.recent.filter((x) => x.loud).length,
      voiced: this.recent.filter((x) => x.voiced).length,
      quiet: 0,
      gone: false,
      strict: this.opts.strict(),
    };
    this.utt = u;
    talkLog("start", "", this.at);
    this.hooks.start();
    void api("/start", { method: "POST" })
      .then((x) => (x.ok ? x.json() : x.json().then((j) => Promise.reject(new Error(j.error || `${x.status}`)))))
      .then(
        (made: { id: string }) => {
          if (u.gone) {
            void api(`/${made.id}`, { method: "DELETE" }).catch(() => {});
            return;
          }
          u.id = String(made.id);
          u.events = sharedEvents(`/api/voice/${u.id}/text`);
          u.events.onmessage = (e) => {
            let m: { text?: string; error?: string };
            try {
              m = JSON.parse(e.data);
            } catch {
              return;
            }
            if (u.gone) return;
            if (typeof m.text === "string" && m.text !== u.text) {
              u.text = m.text;
              this.hooks.text(m.text);
              if (!u.sure && this.talk(u, m.text)) this.confirm(u);
            } else if (m.error) talkLog("error", m.error, this.at);
          };
          this.send(u);
        },
        (e) => {
          if (!u.gone) {
            this.drop();
            this.hooks.nothing();
            this.hooks.state("error", i18n.t("voice:input.transcribeError", { error: (e as Error).message }), "retry");
          }
        },
      );
  }

  /** Whether what's heard is the person talking: words that aren't the reply's own; while a reply is spoken, also a
   *  stretch of voice behind them (a cough the recogniser takes for "Yeah" is short and hardly voiced). */
  private talk(u: Utterance, text: string) {
    if (noWords(text) || this.opts.echo(text)) return false;
    return !u.strict || u.voiced >= 10 || text.trim().split(/\s+/).length >= 2;
  }

  private confirm(u: Utterance) {
    u.sure = true;
    talkLog("sure", `${u.text} (${u.speech} ${this.vad ? "speech" : "loud"}, ${u.voiced} voiced)`, this.at);
    this.hooks.sure(u.text);
  }

  /** What's been recorded since the last time goes to the server (once it has the recording's id). */
  private send(u: Utterance) {
    if (!u.id || !u.pending.length) return;
    const frames = u.pending.splice(0),
      pcm = new Int16Array(frames.length * FRAME);
    frames.forEach((f, i) => pcm.set(f, i * FRAME));
    u.sending = u.sending
      .then(() =>
        api(`/${u.id}/audio`, {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream" },
          body: pcm.buffer as ArrayBuffer,
        }),
      )
      .catch(() => {});
  }

  /** The end of what was said: the rest goes, the server hears it once more, and that's the text. */
  private end(u: Utterance) {
    this.utt = null;
    u.gone = true;
    u.events?.close();
    talkLog("end", u.text, this.at);
    this.hooks.wrapping(true);
    const heardSoFar = u.text;
    this.line = this.line.then(async () => {
      // (The recording's id may still be on its way.)
      for (let i = 0; i < 40 && !u.id; i++) await new Promise((r) => setTimeout(r, 50));
      let text = heardSoFar;
      if (u.id) {
        this.send(u);
        await u.sending;
        text = await api(`/${u.id}/stop`, { method: "POST" })
          .then((x) => (x.ok ? x.json() : null))
          .then(
            (j) => String(j?.text ?? heardSoFar),
            () => heardSoFar,
          );
      }
      text = text.trim();
      talkLog("said", text, this.at);
      this.hooks.wrapping(false);
      if (!text || noWords(text) || this.opts.echo(text)) this.hooks.nothing();
      else this.hooks.said(text);
    });
  }

  /** What was being heard is thrown away. */
  private drop() {
    const u = this.utt;
    this.utt = null;
    if (!u) return;
    u.gone = true;
    u.events?.close();
    if (u.id) void api(`/${u.id}`, { method: "DELETE" }).catch(() => {});
  }
}
