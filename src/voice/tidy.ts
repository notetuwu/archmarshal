// "Tidy what I say" (Settings → Conversation mode, on by default): what the person said in conversation mode, made to
// read as meant before it's sent. Plain rules, no model, and only where they can't change the meaning:
//   - a filler on its own goes ("um", "uh", "erm", "hmm", "äh", "ähm"), with the comma after it; a sentence it began
//     starts with a capital again;
//   - a word or a few said again at once goes the first time ("what what do you", "are we, are we here", "the the
//     invoice", "What? What do you think"), except words often meant twice ("that that", "had had", "no, no", "very
//     very", German "die die", "das das") and numbers, and never across the end of a sentence ("Go. Go.");
//   - a lone cut-off letter right before a filler ("the f uh, the Twitch") goes with it.
// Never applied to dictation into the message box, where the person wants what they said word for word.

/** Fillers on their own, English and German. ("er", "eh" and "ah" are words too: "er" is German for "he".) */
const FILLER = /^(u+h+m*|u+m+|e+r+m+|h+m+|m+h*m+|ä+h+m*|ö+h+m*)$/i;
/** Words said twice in a row on purpose more often than not. */
const MEANT_TWICE = new Set([
  "that",
  "had",
  "is",
  "no",
  "very",
  "really",
  "so",
  "bye",
  "yeah",
  "yes",
  "ha",
  "do",
  "now",
  "nein",
  "ja",
  "die",
  "der",
  "das",
  "sie",
  "es",
  "sehr",
  "gut",
  "na",
  "tja",
  "doch",
  "nee",
]);
/** Letters that are words on their own (a lone one of these isn't a cut-off word). */
const LETTER_WORDS = new Set(["a", "i", "o", "x", "y", "e"]);

interface Tok {
  pre: string;
  word: string;
  post: string;
}
const split = (t: string): Tok[] =>
  t
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}']*)$/u.exec(w)!;
      return { pre: m[1], word: m[2], post: m[3] };
    });
const bare = (t: Tok) => t.word.toLowerCase();
const stops = (post: string) => /[.!?…]/.test(post);
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

export function tidy(text: string): string {
  const all = split(text);
  if (all.length < 2) return text.trim();
  // Fillers go.
  let toks: Tok[] = [];
  /** The words that came right after a filler that went (a sentence they now begin gets its capital). */
  const after = new Set<Tok>();
  let dropped = false;
  for (const t of all) {
    if (!FILLER.test(t.word) || t.pre) {
      const c = { ...t };
      if (dropped) after.add(c);
      dropped = false;
      toks.push(c);
      continue;
    }
    dropped = true;
    const prev = toks[toks.length - 1];
    // A cut-off letter just before it goes too ("the f uh").
    if (prev && !prev.post && prev.word.length === 1 && /\p{Ll}/u.test(prev.word) && !LETTER_WORDS.has(prev.word))
      toks.pop();
    const before = toks[toks.length - 1];
    // The end of a sentence (or "…") it carried stays, on the word before: "okay, um. So" → "okay. So".
    const end = t.post.replace(/[^.!?…]/g, "");
    if (before && end && !stops(before.post)) before.post = before.post.replace(/[,;:]+$/, "") + end;
  }
  if (!toks.length) return text.trim();
  // Said again at once: three words, two, one; the first time goes, the second stays (it carries what follows).
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + 2 * n <= toks.length; i++) {
      const a = toks.slice(i, i + n),
        b = toks.slice(i + n, i + 2 * n);
      if (!a.every((x, k) => bare(x) && bare(x) === bare(b[k]) && !x.pre.trim())) continue;
      if (a.some((x) => /\d/.test(x.word))) continue;
      if (n === 1 && MEANT_TWICE.has(bare(a[0]))) continue;
      // (Inside a sentence only; a single word's "?" is a restart when more follows: "What? What do you think".)
      if (a.slice(0, -1).some((x) => x.post)) continue;
      const between = a[n - 1].post;
      if (/[.!…]/.test(between)) continue;
      if (between.includes("?") && (n > 1 || i + 2 * n >= toks.length || stops(b[n - 1].post))) continue;
      const first = a[0],
        second = b[0];
      if (/^\p{Lu}/u.test(first.word) && /^\p{Ll}/u.test(second.word)) second.word = capital(second.word);
      if (after.has(first)) after.add(second);
      toks.splice(i, n);
      i--;
    }
  }
  // A sentence a filler began starts with a capital now.
  toks.forEach((t, i) => {
    if (after.has(t) && (i === 0 || stops(toks[i - 1].post)) && /^\p{Ll}/u.test(t.word)) t.word = capital(t.word);
  });
  // A comma left at the very end goes.
  const last = toks[toks.length - 1];
  last.post = last.post.replace(/^[,;:]+$/, "");
  toks = toks.filter((t) => t.word || t.pre || t.post);
  return toks
    .map((t) => t.pre + t.word + t.post)
    .join(" ")
    .trim();
}
