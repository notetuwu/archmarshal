// Text in sentences as the server says them best (short ones joined to the next, long ones cut at a comma), and a long
// first sentence in two so the voice starts sooner.
import { SENTENCE_END } from "../../../shared/sayable";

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

/** A long sentence in two at a clause (", ", "; ", ": ", " – ") between its 40th and 110th letter, the last one there. */
export function firstCut(s: string): string[] {
  if (s.length < 130) return [s];
  let at = -1;
  for (const m of s.slice(0, 112).matchAll(/[,;:](?=\s)|\s[–—](?=\s)/g))
    if (m.index! >= 40) at = m.index! + m[0].length;
  return at < 0 || s.length - at < 30 ? [s] : [s.slice(0, at).trim(), s.slice(at).trim()];
}
