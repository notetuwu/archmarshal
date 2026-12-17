// Conversation mode draws a reply in step with the voice (Talk.tsx speaks it, ChatView.tsx draws it): a sentence shows
// when the voice starts saying it, word by word over the time its sound lasts, and what isn't said yet isn't drawn. A
// part the voice says nothing for (a table, a step of the trail, a sentence said already) shows when its place in the
// speech is reached; a code block shows whole as "A code block" starts. Stopped, cut off or left, the rest shows at once.
// Only what is drawn is paced: the stored message is whole from the start, so a reload or another window shows it all.
//
// The time is the AudioContext's own (speak.ts), so a voice held while someone may be starting to talk holds the words
// too. Without a real voice (the stand-in of talkSpeech.ts) nothing is paced.
import { useEffect, useState, useSyncExternalStore } from "react";
import { languageOf, SENTENCE_ENDS, spokenLength, writtenAt, type Lang } from "../../shared/sayable";
import type { Part } from "../../shared/types";

/** Words appear one by one over a sentence's sound (false: the whole sentence as the voice starts it). Tried both: one
 *  by one reads as being said, the sound's length is known, and a whole sentence at once ran well ahead of a long one. */
const WORD_BY_WORD = true;

// ---- A reply in pieces, as it's said ---------------------------------------------------------------------------------

/** A piece of a reply: in which part, where it begins and ends in that part's text (a part that isn't text: 0 and
 *  Infinity), what's said for it ("" for nothing), and whether it shows whole as soon as it's reached (a code block, a
 *  table, a formula: never cut in the middle). */
export interface Seg {
  part: number;
  from: number;
  to: number;
  say: string;
  atOnce?: boolean;
}

const FENCE = /^\s*(`{3,}|~{3,})/;
const SKIPPED = (l: string) =>
  /^\s*\|/.test(l) || /\|\s*$/.test(l) || /^\s*([-*_]\s*){3,}$/.test(l) || /^\s*<\/?[a-z][^>]*>\s*$/i.test(l);
const OWN = /^\s{0,3}#{1,6}\s|^\s*(?:[-*+]|\d+[.)])\s/;
/** Where a sentence ends inside a paragraph (as speak.ts's SENTENCE_END, once what follows has begun). */
const ENDS = SENTENCE_ENDS;
/** How many letters the voice says for a text, and where in the text it is after `n` of them: the voice says
 *  "1.964,55 €" in forty-odd letters, so the words are drawn by what's said for them, not by how they're written. */
const saidCache = new Map<string, { lang: Lang; len: number }>();
function saidLength(text: string): number {
  let c = saidCache.get(text);
  if (!c) {
    const lang = languageOf(text);
    c = { lang, len: spokenLength(text, lang) };
    if (saidCache.size > 200) saidCache.clear();
    saidCache.set(text, c);
  }
  return c.len;
}
const writtenAfter = (text: string, n: number) => {
  saidLength(text);
  return writtenAt(text, saidCache.get(text)!.lang, n);
};

/** A part's Markdown in pieces: its blocks (a paragraph, a heading, a list item, a code block, a table), and the
 *  paragraphs and items in sentences. `whole`: no more text will come (else the last piece may still grow, and is left
 *  out). Each piece is [from, to) in the text; together they cover it. */
export function mdPieces(text: string, whole: boolean): { from: number; to: number; atOnce: boolean }[] {
  const lines: { s: number; e: number; next: number }[] = [];
  for (let i = 0; i < text.length;) {
    const j = text.indexOf("\n", i),
      e = j < 0 ? text.length : j;
    lines.push({ s: i, e, next: j < 0 ? text.length : j + 1 });
    i = e === text.length ? e : j + 1;
  }
  const cuts = new Set<number>(),
    once = new Set<number>();
  const line = (k: number) => text.slice(lines[k].s, lines[k].e);
  for (let k = 0; k < lines.length;) {
    const l = line(k);
    if (!l.trim()) {
      k++;
      continue;
    }
    cuts.add(lines[k].s);
    const f = FENCE.exec(l);
    if (f) {
      once.add(lines[k].s);
      k++;
      while (k < lines.length && !line(k).trim().startsWith(f[1])) k++;
      k++;
      continue;
    }
    if (/^\s*\$\$/.test(l)) {
      once.add(lines[k].s);
      const one = /^\s*\$\$.+\$\$\s*$/.test(l);
      k++;
      if (!one) {
        while (k < lines.length && !/\$\$\s*$/.test(line(k))) k++;
        k++;
      }
      continue;
    }
    if (SKIPPED(l)) {
      once.add(lines[k].s);
      while (k < lines.length && line(k).trim() && SKIPPED(line(k))) k++;
      continue;
    }
    if (/^\s{0,3}#{1,6}\s/.test(l)) {
      k++;
      continue;
    }
    // A paragraph, a list item or a quote: its lines up to a blank one or the next block; cut where sentences end.
    const quote = /^\s*>/.test(l),
      from = lines[k].s;
    k++;
    while (k < lines.length) {
      const n = line(k);
      if (!n.trim() || FENCE.test(n) || SKIPPED(n) || OWN.test(n) || /^\s*\$\$/.test(n) || /^\s*>/.test(n) !== quote)
        break;
      k++;
    }
    const to = lines[k - 1].e,
      block = text.slice(from, to);
    for (const m of block.matchAll(ENDS)) cuts.add(from + m.index! + m[0].length);
  }
  const at = [...cuts].filter((c) => c > 0 && c < text.length).sort((a, b) => a - b);
  const out: { from: number; to: number; atOnce: boolean }[] = [];
  let start = 0;
  for (const c of [...at, text.length]) {
    if (c > start)
      out.push({ from: start, to: c, atOnce: once.has(start) || (start === 0 && once.has(firstLine(text))) });
    start = c;
  }
  if (!whole) out.pop();
  return out;
}
const firstLine = (text: string) => {
  const m = /\S/.exec(text);
  if (!m) return 0;
  return text.lastIndexOf("\n", m.index) + 1;
};

/** A reply's parts in pieces, in order: each text part's pieces, and one piece for every other part (a tool says its
 *  `say`, when the server gave it one: the line said for a tool the model called without a word first). Only what's
 *  whole: the text being written stops at its last whole sentence. Every part has at least one piece. */
export function segsOf(parts: Part[], done: boolean, speakable: (md: string) => string): Seg[] {
  const out: Seg[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i],
      whole = done || i < parts.length - 1;
    if (p.type !== "text") {
      out.push({ part: i, from: 0, to: Infinity, say: p.type === "tool" && p.say ? p.say : "" });
      continue;
    }
    if (!p.text.trim()) {
      if (whole) out.push({ part: i, from: 0, to: Infinity, say: "" });
      continue;
    }
    for (const x of mdPieces(p.text, whole))
      out.push({
        part: i,
        from: x.from,
        to: x.to,
        say: speakable(p.text.slice(x.from, x.to)).trim(),
        ...(x.atOnce ? { atOnce: true } : {}),
      });
    if (!whole) break;
  }
  return out;
}

// ---- Where the voice is --------------------------------------------------------------------------------------------

/** When a line's sound began and how long it lasts, by the clock it plays to (speak.ts). */
export interface Timing {
  start: number;
  dur: number;
  clock: () => number;
}
interface Line {
  first: number;
  last: number;
  text: string;
  t: Timing;
}

/** One reply being said: its pieces, how many show whole, and the line being said. */
export class Pace {
  segs: Seg[] = [];
  /** The pieces before this one show whole. */
  full = 0;
  line: Line | null = null;
  /** Everything shows (stopped, cut off, left, or a new reply). */
  over = false;
  v = 0;
  key = "";
  /** Pieces that came whole (`at`: how many there were before them). */
  add(at: number, segs: Seg[]) {
    if (this.over) return;
    this.segs = [...this.segs.slice(0, at), ...segs];
    this.settle();
  }
  /** A line's sound starts: it covers pieces `first` to `last`. */
  begin(first: number, last: number, text: string, t: Timing) {
    if (this.over) return;
    this.full = Math.max(this.full, first);
    this.line = { first, last, text, t };
    said = { text, t };
    this.touch();
  }
  /** A line is over (said, or skipped): its pieces show whole, and what follows that says nothing. */
  end(last: number) {
    if (this.over) return;
    this.full = Math.max(this.full, last + 1);
    if (this.line && this.line.last <= last) {
      if (said?.text === this.line.text) said = { text: this.line.text, t: null };
      this.line = null;
    }
    this.settle();
  }
  /** Everything shows from now on. */
  reveal() {
    if (this.over) return;
    this.over = true;
    this.line = null;
    if (live === this) {
      said = null;
      live = null;
    }
    this.touch();
    if (paces.get(this.key) === this) paces.delete(this.key);
  }
  /** It's the one drawn for this key (a chat's answer, ChatView), and the one the island shows. */
  attach(key: string) {
    if (this.over || paces.get(key) === this) return;
    if (this.key && paces.get(this.key) === this) paces.delete(this.key);
    this.key = key;
    paces.set(key, this);
    if (live !== this) {
      live = this;
      said = { text: "", t: null };
    }
    this.touch();
  }
  private settle() {
    if (!this.line) while (this.full < this.segs.length && !this.segs[this.full].say) this.full++;
    this.touch();
  }
  private touch() {
    this.v++;
    ping();
  }
}

const paces = new Map<string, Pace>();
/** The reply being said now, and its line (null when nothing's paced: the island shows what it always did). */
let live: Pace | null = null;
let said: { text: string; t: Timing | null } | null = null;
let version = 0;
const fans = new Set<() => void>();
function ping() {
  version++;
  for (const f of fans) f();
}
const subscribe = (f: () => void) => {
  fans.add(f);
  return () => {
    fans.delete(f);
  };
};

/** How far into a line's sound it is, 0 to 1. */
const progress = (t: Timing) => (t.dur > 0 ? Math.min(1, Math.max(0, (t.clock() - t.start) / t.dur)) : 1);

/** Where a text is cut to show the word at `pos` (a word shows as the voice begins it): at the first space from there
 *  on that is outside code and links, at `end` at the latest. And what has to be closed there (`**`, `` ` ``…) so the
 *  Markdown drawn up to it doesn't show its marks. */
export function cutAt(text: string, from: number, pos: number, end = text.length): { at: number; close: string } {
  let code = false,
    link = 0;
  const open: string[] = [];
  const closing = () => [...open].reverse().join("");
  for (let i = from; i < Math.min(end, text.length); i++) {
    const c = text[i];
    if (code) {
      if (c === "`") code = false;
      continue;
    }
    if (link === 2) {
      if (c === ")") link = 0;
      continue;
    }
    if (c === "`") code = true;
    else if (c === "[") link = 1;
    else if (c === "]" && link === 1) {
      if (text[i + 1] === "(") {
        link = 2;
        i++;
      } else link = 0;
    } else if (text.startsWith("**", i) || text.startsWith("__", i) || text.startsWith("~~", i)) {
      const m = text.slice(i, i + 2);
      if (open[open.length - 1] === m) open.pop();
      else open.push(m);
      i++;
    } else if (c === "*" && !(/\s/.test(text[i - 1] || " ") && /\s/.test(text[i + 1] || " "))) {
      if (open[open.length - 1] === "*") open.pop();
      else open.push("*");
    } else if (/\s/.test(c) && !link && i > from && i >= pos) return { at: i, close: closing() };
  }
  return { at: Math.min(end, text.length), close: "" };
}

/** The parts to draw now: whole up to what's been said, the sentence being said up to the word it's at, nothing after.
 *  The parts themselves when nothing's paced. */
export function drawn(parts: Part[], pace: Pace | null | undefined): Part[] {
  if (!pace || pace.over) return parts;
  const upTo = new Map<number, number>();
  const show = (s: Seg, to: number) => upTo.set(s.part, Math.max(upTo.get(s.part) ?? 0, to));
  for (let k = 0; k < Math.min(pace.full, pace.segs.length); k++) show(pace.segs[k], pace.segs[k].to);
  const cut = new Map<number, string>();
  const L = pace.line;
  if (L && L.first <= pace.full) {
    const segs = pace.segs.slice(pace.full, L.last + 1);
    // (By what's said: a number takes as long as its words.)
    const total = segs.reduce((n, s) => n + saidLength(s.say), 0);
    let left = WORD_BY_WORD ? progress(L.t) * total : total;
    for (const s of segs) {
      const len = saidLength(s.say);
      if (s.atOnce || s.to === Infinity || left >= len || !len) {
        show(s, s.to);
        left -= len;
        if (left < 0) break;
        continue;
      }
      const p = parts[s.part];
      if (p?.type === "text") {
        const c = cutAt(
          p.text,
          s.from,
          s.from + Math.floor((writtenAfter(s.say, left) / s.say.length) * (s.to - s.from)),
          s.to,
        );
        if (c.at > s.from) {
          show(s, c.at);
          if (c.close) cut.set(s.part, c.close);
        }
      }
      break;
    }
  }
  const out: Part[] = [];
  for (let i = 0; i < parts.length && upTo.has(i); i++) {
    const p = parts[i],
      to = upTo.get(i)!;
    if (p.type !== "text" || to >= p.text.length) {
      out.push(p);
      continue;
    }
    const text = p.text.slice(0, to).trimEnd() + (cut.get(i) || "");
    if (text.trim()) out.push({ ...p, text });
  }
  return out;
}

/** An answer's parts as they're drawn now: paced while its reply is said (`key`: ChatView's for that answer), with a
 *  tick while a line is being said. */
export function usePaced(key: string, parts: Part[]): { parts: Part[]; paced: boolean } {
  // (Only this answer's own changes draw it again.)
  useSyncExternalStore(subscribe, () => paces.get(key)?.v ?? -1);
  const pace = paces.get(key);
  const [, tick] = useState(0);
  const speaking = !!pace?.line && WORD_BY_WORD;
  useEffect(() => {
    if (!speaking) return;
    const t = window.setInterval(() => tick((n) => n + 1), 90);
    return () => window.clearInterval(t);
  }, [speaking, pace]);
  return { parts: drawn(parts, pace), paced: !!pace && !pace.over };
}

/** The line the island shows while it speaks: the words said so far of the line being said, the whole of the last one
 *  said meanwhile; null when nothing is paced (no voice: the island shows its line as always). */
export function useSaidLine(): string | null {
  useSyncExternalStore(subscribe, () => version);
  const [, tick] = useState(0);
  const t = said?.t;
  useEffect(() => {
    if (!t || !WORD_BY_WORD) return;
    const i = window.setInterval(() => tick((n) => n + 1), 90);
    return () => window.clearInterval(i);
  }, [t]);
  if (!said) return null;
  if (!said.t) return said.text;
  // (A word shows as the voice begins it.)
  const n = writtenAfter(said.text, progress(said.t) * saidLength(said.text)),
    sp = said.text.indexOf(" ", n + 1);
  return !WORD_BY_WORD || sp < 0 ? said.text : `${said.text.slice(0, sp)}…`;
}
