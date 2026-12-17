// Reading aloud, in the page: text goes to the server sentence by sentence (server/speech.ts makes the sound on this
// computer), and each sentence is played as soon as its sound is there, while the next ones are being made. One queue
// for the whole page: a second speak() is said after the first, unless it interrupts. It plays through the page's own
// AudioContext, so the browser's echo canceller has it as its reference while conversation mode listens.
//
// Also what of an answer's Markdown is worth saying (speakable), the person's choices (the voice, how fast, whether
// answers are read by themselves: useSpeech), and which answer is being read (readAnswer, useReading).
import { useEffect, useState } from "react";
import i18n from "i18next";
import { languageOf, SENTENCE_END, SENTENCE_ENDS, type Lang } from "../../shared/sayable";

// ---- What's set up and picked ------------------------------------------------------------------------------------------

/** installed and size: Supertonic's; kokoro: the other engine's; voice and voiceDe: the voices that read English and
 *  German now (server/speech.ts). */
export interface SpeechState {
  installed: boolean;
  ready: boolean;
  size: number;
  voice: string;
  voiceDe: string;
  rate: number;
  auto: boolean;
  kokoro: { installed: boolean; size: number };
  voiceEngine: { installed: boolean; size: number };
  download?: {
    model: "supertonic" | "kokoro";
    stage: "engine" | "model";
    received: number;
    total: number;
    error?: string;
  };
}
let known: SpeechState | null = null,
  asking: Promise<SpeechState | null> | null = null;
const watchers = new Set<(s: SpeechState | null) => void>();
/** Says to every part of the page what the server said (after a change in Settings, say). */
export function setSpeechState(s: SpeechState | null) {
  known = s;
  for (const f of watchers) f(s);
}
/** What's set up and picked, asked of the server once (and again with `fresh`). */
export function speechState(fresh = false): Promise<SpeechState | null> {
  if (known && !fresh) return Promise.resolve(known);
  return (asking ||= fetch("/api/voice/speech")
    .then(
      (r) => (r.ok ? r.json() : null),
      () => null,
    )
    .then((s) => {
      asking = null;
      if (s) setSpeechState(s);
      return s;
    }));
}
/** The same, for a component: null until the server has said. */
export function useSpeech(): SpeechState | null {
  const [s, setS] = useState(known);
  useEffect(() => {
    watchers.add(setS);
    void speechState();
    return () => {
      watchers.delete(setS);
    };
  }, []);
  return s;
}

/** The engine is installed and a voice is chosen. */
export async function speakReady(): Promise<boolean> {
  const s = await speechState(!known?.ready);
  return !!s?.ready && !!s.voice;
}

// ---- The queue ----------------------------------------------------------------------------------------------------------

/** When a line's sound began and how long it lasts, by the clock it plays to (the AudioContext's, which stands still
 *  while the voice is held): what conversation mode draws the reply's words by (pace.ts). */
export interface LineTiming {
  start: number;
  dur: number;
  clock: () => number;
}
/** A line to say, and who wants to know when its sound starts and when it's over (said, or skipped). */
export interface LineToSay {
  text: string;
  begin?: (t: LineTiming) => void;
  end?: () => void;
}
interface Line extends LineToSay {
  voice?: string;
  rate?: number;
  lang?: Lang;
  audio?: Promise<AudioBuffer | null>;
  stop?: AbortController;
  last?: () => void;
}
/** The language of what was said last: a line with too few words to tell ("1.964,55 € netto.") is said in it. */
let lastLang: Lang | undefined;
let lines: Line[] = [];
/** Raised by stopSpeaking: what was under way before it is dropped. */
let gen = 0;
let ctx: AudioContext | null = null,
  playing: AudioBufferSourceNode | null = null,
  pumping = false,
  speaking = false;
const listeners = new Set<(speaking: boolean) => void>();
/** What's waited for (each speak()'s promise), resolved when it's said or stopped. */
const waiting = new Set<() => void>();
/** How many sentences are being made ahead of the one that plays. */
const AHEAD = 2;

function setSpeaking(on: boolean) {
  if (on === speaking) return;
  speaking = on;
  for (const f of listeners) f(on);
}
export const isSpeaking = () => speaking;
export function onSpeaking(fn: (speaking: boolean) => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Where a sentence ends (shared/sayable.ts, the same as the server's): not in "1.964,55 €", "am 3. Oktober", "z. B.". */
export { SENTENCE_END };
/** The text in sentences, as the server takes them best: short ones joined to the next, long ones cut at a comma. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  const parts = text.replace(/\r/g, "").split(SENTENCE_END);
  let held = "";
  for (const p of parts) {
    let s = (held ? `${held} ${p}` : p).trim();
    held = "";
    if (!s) continue;
    // (Too short to be said well alone, "Yes." or "1.": goes with the next one.)
    if (s.length < 24 && !/\n/.test(s)) {
      held = s;
      continue;
    }
    while (s.length > 280) {
      const cut = Math.max(s.lastIndexOf(", ", 240), s.lastIndexOf("; ", 240), s.lastIndexOf(" ", 260), 120);
      out.push(s.slice(0, cut + 1).trim());
      s = s.slice(cut + 1).trim();
    }
    out.push(s);
  }
  if (held) out.push(held);
  return out;
}

async function synth(l: Line): Promise<AudioBuffer | null> {
  l.stop = new AbortController();
  const r = await fetch("/api/voice/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: l.text, voice: l.voice, rate: l.rate, lang: l.lang }),
    signal: l.stop.signal,
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.error || `HTTP ${r.status}`);
  }
  const bytes = await r.arrayBuffer();
  ctx ||= new AudioContext();
  return ctx.decodeAudioData(bytes);
}

/** The sound of the line that plays next and of the AHEAD after it is asked for (each once). */
function ahead() {
  for (const l of lines.slice(0, AHEAD + 1))
    l.audio ||= synth(l).catch((e) => {
      if ((e as Error).name !== "AbortError") failed((e as Error).message);
      return null;
    });
}

/** Plays the lines in order, each as soon as its sound is there; the next ones are made meanwhile. */
async function pump() {
  if (pumping) return;
  pumping = true;
  const mine = gen;
  try {
    while (lines.length && mine === gen) {
      ahead();
      const l = lines[0];
      setSpeaking(true);
      const buf = await l.audio;
      if (mine !== gen) return;
      if (buf) {
        ctx ||= new AudioContext();
        // (Held on purpose, conversation mode hearing someone start to talk: it goes on where it was, or is stopped.)
        while (paused && mine === gen) await new Promise<void>((r) => unpause.add(r));
        if (mine !== gen) return;
        if (ctx.state === "suspended")
          await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
        // (The browser plays nothing until the person has done something on the page: said, and stopped.)
        if (ctx.state !== "running") {
          failed(i18n.t("voice:readAloud.soundBlocked"));
          stopSpeaking();
          return;
        }
        await new Promise<void>((done) => {
          const src = ctx!.createBufferSource();
          src.buffer = buf;
          src.connect(ctx!.destination);
          src.onended = () => {
            if (playing === src) playing = null;
            done();
          };
          playing = src;
          src.start();
          // (Its time as heard: what was handed to the speakers a moment ago is heard now.)
          const c = ctx!,
            lag = () => c.outputLatency || c.baseLatency || 0;
          try {
            l.begin?.({ start: c.currentTime, dur: buf.duration, clock: () => c.currentTime - lag() });
          } catch {
            /* the drawing's own trouble */
          }
        });
        if (mine !== gen) return;
      }
      lines.shift();
      try {
        l.end?.();
      } catch {
        /* as above */
      }
      l.last?.();
    }
  } finally {
    if (mine === gen) {
      pumping = false;
      setSpeaking(false);
    }
  }
}

/** What went wrong, for whoever shows it (the button that read, Settings). */
let lastError = "";
const errorWatchers = new Set<(e: string) => void>();
function failed(e: string) {
  lastError = e;
  for (const f of errorWatchers) f(e);
}
export function onSpeechError(fn: (e: string) => void): () => void {
  errorWatchers.add(fn);
  return () => {
    errorWatchers.delete(fn);
  };
}
export const speechError = () => lastError;

/** Queues plain text (no Markdown) to be spoken sentence by sentence; resolves when it has been said, or was stopped.
 *  `interrupt` drops what's queued and being said first. */
export function speak(
  text: string,
  opts: { voice?: string; rate?: number; interrupt?: boolean; lang?: Lang } = {},
): Promise<void> {
  const said = sentences(text);
  // (Nothing is playing: the first sound waits for the whole first sentence to be made, about a tenth of its length
  // with Kokoro. A long one is said in two, cut where it pauses anyway, so the voice starts sooner.)
  if (said.length && (opts.interrupt || (!speaking && !lines.length))) said.splice(0, 1, ...firstCut(said[0]));
  return speakLines(
    said.map((s) => ({ text: s })),
    opts,
  );
}
/** A long sentence in two at a clause (", ", "; ", ": ", " – ") between its 40th and 110th letter, the last one there. */
export function firstCut(s: string): string[] {
  if (s.length < 130) return [s];
  let at = -1;
  for (const m of s.slice(0, 112).matchAll(/[,;:](?=\s)|\s[–—](?=\s)/g))
    if (m.index! >= 40) at = m.index! + m[0].length;
  return at < 0 || s.length - at < 30 ? [s] : [s.slice(0, at).trim(), s.slice(at).trim()];
}

/** Queues lines as they are (no cutting into sentences), each said as one sound; `begin` and `end` are told when its
 *  sound starts and when it's over. Resolves when the last has been said, or was stopped. `lang`: the language of the
 *  text they come from (else guessed from all of them together, and what was said before): the server says a line
 *  in it when the line alone has too few words to tell. */
export function speakLines(
  items: LineToSay[],
  opts: { voice?: string; rate?: number; interrupt?: boolean; lang?: Lang } = {},
): Promise<void> {
  if (opts.interrupt) stopSpeaking();
  // (A sound can only start after the person did something on the page; the context is made now when it can be.)
  try {
    ctx ||= new AudioContext();
    if (ctx.state === "suspended" && !paused) void ctx.resume().catch(() => {});
  } catch {
    /* none */
  }
  const said = items.filter((x) => x.text.trim());
  if (!said.length) return Promise.resolve();
  lastError = "";
  const lang = (lastLang = opts.lang || languageOf(said.map((s) => s.text).join(" "), lastLang));
  return new Promise<void>((resolve) => {
    const done = () => {
      waiting.delete(done);
      resolve();
    };
    waiting.add(done);
    said.forEach((s, i) =>
      lines.push({ ...s, voice: opts.voice, rate: opts.rate, lang, last: i === said.length - 1 ? done : undefined }),
    );
    // (While a sentence plays, the ones just queued are made already.)
    if (pumping) ahead();
    void pump();
  });
}

/** Holds what's being said where it is, at once (conversation mode: someone may be starting to talk). The sound is
 *  the page's own (its AudioContext), so holding it is suspending that; resumeSpeaking goes on from the same place. */
let paused = false;
const unpause = new Set<() => void>();
export function pauseSpeaking(): void {
  if (paused || !speaking) return;
  paused = true;
  void ctx?.suspend().catch(() => {});
}
export function resumeSpeaking(): void {
  if (!paused) return;
  paused = false;
  void ctx?.resume().catch(() => {});
  for (const f of [...unpause]) f();
  unpause.clear();
}
export const isPaused = () => paused;

/** Stops what's being said, and drops what's queued. */
export function stopSpeaking(): void {
  if (paused) resumeSpeaking();
  gen++;
  for (const l of lines) l.stop?.abort();
  lines = [];
  try {
    playing?.stop();
  } catch {
    /* already over */
  }
  playing = null;
  pumping = false;
  for (const f of [...waiting]) f();
  setSpeaking(false);
  if (reading) {
    hushed.add(reading.key);
    setReading(null);
  }
}

// ---- An answer's Markdown, as something to say -------------------------------------------------------------------------

/** An answer's Markdown as plain text fit to be spoken: code blocks become "A code block." (once each), tables and
 *  pictures are left out, a link is its words (not its address), and the marks of Markdown go. Blocks are on lines of
 *  their own, each ending in a stop so the voice pauses there. */
export function speakable(markdown: string): string {
  const out: string[] = [];
  let para: string[] = [],
    fence: string | null = null,
    math = false,
    quoting = false;
  const end = (t: string) => (/[.!?…:;,]["')\]]*$/.test(t) ? t : `${t}.`);
  const flush = () => {
    const t = inline(para.join(" ")).trim();
    para = [];
    if (t) out.push(end(t));
  };
  for (const raw of markdown.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    if (fence !== null) {
      if (line.trim().startsWith(fence)) fence = null;
      continue;
    }
    const f = /^\s*(`{3,}|~{3,})/.exec(line);
    if (f) {
      flush();
      fence = f[1];
      out.push("A code block.");
      continue;
    }
    // (A formula on lines of its own, between $$ and $$: not said.)
    if (math) {
      if (/\$\$\s*$/.test(line)) math = false;
      continue;
    }
    if (/^\s*\$\$/.test(line)) {
      flush();
      math = !/^\s*\$\$.+\$\$\s*$/.test(line);
      continue;
    }
    // Not said: tables (a row starts or ends with a bar), rules, lines of HTML. A blank line ends a paragraph.
    if (
      !line.trim() ||
      /^\s*\|/.test(line) ||
      /\|\s*$/.test(line) ||
      /^\s*([-*_]\s*){3,}$/.test(line) ||
      /^\s*<\/?[a-z][^>]*>\s*$/i.test(line)
    ) {
      flush();
      continue;
    }
    // A heading, a list item or a quote's line is a block of its own; other lines go on the paragraph before.
    const own = /^\s{0,3}#{1,6}\s|^\s*(?:[-*+]|\d+[.)])\s/.test(line),
      quote = /^\s*>/.test(line);
    if (own || quote !== quoting) flush();
    quoting = quote;
    para.push(
      line
        .replace(/^\s{0,3}#{1,6}\s+/, "")
        .replace(/^\s*>+\s?/, "")
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, ""),
    );
    if (own && /^\s{0,3}#/.test(line)) flush();
  }
  flush();
  return out.join("\n");
}

/** Marks inside a line: links and pictures, code, emphasis, citations, bare addresses. */
function inline(s: string): string {
  return s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // pictures
    .replace(/\[\[(\d+)\]\]\([^)]*\)/g, "") // a report's citations, made links
    .replace(/\[([^\]]+)\]\((?:<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\)/g, "$1") // links: their words
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, "$1") // reference links
    .replace(/<(https?:\/\/[^>]+)>/g, "a link") // autolinks
    .replace(/\bhttps?:\/\/[^\s)>\]]*[^\s)>\].,;:!?'"]/g, "a link") // bare addresses
    .replace(/<\/?[a-z][^>]*>/gi, "") // inline HTML
    .replace(/`([^`]+)`/g, "$1") // inline code: its text
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(\*|_)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/~~(.+?)~~/g, "$1")
    .replace(/\[\d{1,3}(?:\s*[,;]\s*\d{1,3})*\]/g, "") // citations [3]
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1");
}

// ---- Which answer is being read --------------------------------------------------------------------------------------

/** The answer being read (its key, "chat:index"), and what of it was handed to speak() so far. */
let reading: { key: string; said: string } | null = null;
const readingWatchers = new Set<(key: string | null) => void>();
function setReading(r: typeof reading) {
  reading = r;
  for (const f of readingWatchers) f(r?.key ?? null);
}
/** Answers whose reading was stopped while they were being written: they aren't taken up again. */
const hushed = new Set<string>();

/** Reads an answer aloud from its start (what was being read stops). */
export function readAnswer(key: string, markdown: string) {
  stopSpeaking();
  const text = speakable(markdown);
  setReading({ key, said: text });
  void speak(text).then(() => {
    if (reading?.key === key) setReading(null);
  });
}

/** An answer being written, read as it comes: each time more of it is there, the sentences that are whole by now and
 *  weren't said yet are queued. `done`: it's whole, the rest goes too. Only one answer at a time is followed: another
 *  one already being read keeps going. */
export function followAnswer(key: string, markdown: string, done: boolean) {
  if (hushed.has(key) || (reading && reading.key !== key && (speaking || lines.length))) return;
  if (!reading || reading.key !== key) setReading({ key, said: "" });
  const r = reading!;
  const text = speakable(markdown);
  // What's whole: up to the last end of a sentence that more text follows (all of it once the answer is done).
  let upTo = text.length;
  // (Where sentences end as `sentences` cuts them, so "am 3." isn't said apart from "Oktober" that comes next.)
  if (!done) {
    const m = [...text.matchAll(SENTENCE_ENDS)].pop(),
      nl = text.lastIndexOf("\n", text.length - 1);
    upTo = Math.max(m ? m.index! : 0, nl > 0 && nl < text.length - 1 ? nl : 0);
  }
  // Where what was said ends in the text as it is now (a mark of Markdown that closed since can shift it a little).
  let from = r.said.length;
  if (!text.startsWith(r.said)) {
    const tail = r.said.slice(-40),
      i = tail ? text.lastIndexOf(tail) : -1;
    if (i >= 0) from = i + tail.length;
  }
  if (upTo <= from) {
    if (done && !speaking && !lines.length) setReading(null);
    return;
  }
  r.said = text.slice(0, upTo);
  void speak(text.slice(from, upTo)).then(() => {
    if (done && reading === r && !lines.length) setReading(null);
  });
}

/** Whether this answer is the one being read. */
export function useReading(key: string): boolean {
  const [on, setOn] = useState(reading?.key === key);
  useEffect(() => {
    const f = (k: string | null) => setOn(k === key);
    readingWatchers.add(f);
    f(reading?.key ?? null);
    return () => {
      readingWatchers.delete(f);
    };
  }, [key]);
  return on;
}
