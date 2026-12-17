// What of a reply is drawn now: whole up to what's been said, the sentence being said up to the word the voice is at
// (cutAt closes the Markdown marks left open there), nothing after.
import type { Part } from "../../../shared/types";
import type { Pace } from "./Pace";
import type { Seg } from "./pieces";
import { progress, saidLength, WORD_BY_WORD, writtenAfter } from "./said";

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
