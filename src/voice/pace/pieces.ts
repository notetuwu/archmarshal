// A reply in pieces, as conversation mode says it: a part's Markdown cut into blocks and sentences (mdPieces), and a
// reply's parts into the pieces the voice says one after the other (segsOf).
import type { Part } from "../../../shared/types";
import { SENTENCE_ENDS } from "../../../shared/sayable";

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
