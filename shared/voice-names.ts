// Names voice input should know (Archmarshal, the models' names), put right where the model heard them wrong;
// part of voicetext.ts, which joins voice input's pieces of text.

// ---- Names it should know -------------------------------------------------------------------------------------------
//
// Parakeet can't be told which words to expect, so a name it doesn't know comes out as what it sounds like ("Arc
// Marshall", "the Quinn model", "Quenmodell"). What it wrote is put right afterwards, only where that is safe:
//   - it's written with a capital (the model took it for a name; "queen", "whisper" and "strata" in small letters are
//     words, and stay);
//   - it sounds the same: the same consonants in the same order, after the usual confusions (ch/k, sch/sh/s, qu/kw, d/t,
//     b/p, v/f, doubled letters), and differs by few letters (2; 3 for a long name, whose sounds may differ by one);
//   - a short name (five letters or fewer: "Qwen") only where it fits: a model's name before "model" or in "…modell";
//   - never a number, never across a sentence's end, never into another name of the list.

/** A name, and whether it's a model's (it fits before "model"). */
export interface KnownName {
  word: string;
  model?: boolean;
}
const lettersOf = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^a-z]/g, "");
/** What a word sounds like, roughly: its first letter and the consonants after it, with the usual confusions as one. */
export function soundOf(s: string): string {
  const t = lettersOf(s)
    .replace(/sch/g, "s")
    .replace(/sh/g, "s")
    .replace(/ch/g, "k")
    .replace(/ck/g, "k")
    .replace(/qu/g, "kw")
    .replace(/ph/g, "f")
    .replace(/th/g, "t")
    .replace(/[cqg]/g, "k")
    .replace(/[zx]/g, "s")
    .replace(/v/g, "f")
    .replace(/d/g, "t")
    .replace(/b/g, "p")
    .replace(/y/g, "i")
    .replace(/(?<=.)h/g, "");
  return (t.charAt(0) + t.slice(1).replace(/[aeiou]/g, "")).replace(/(.)\1+/g, "$1");
}
function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return d[b.length];
}
const MODEL_WORD = /^(model|models|modell|modells|modelle|modellen)$/i;
const COMPOUND = /^(.{3,}?)(-?)(modell|modells|modelle|model)$/i;

/** The names in `text` that sound like one of `names` but aren't written so, put right (see above). */
export function correctNames(text: string, names: KnownName[]): string {
  const list = names
    .map((n) => ({ ...n, letters: lettersOf(n.word), sound: soundOf(n.word) }))
    .filter((n) => n.letters.length >= 3);
  if (!list.length) return text;
  const known = new Set(list.map((n) => n.letters));
  const toks = text.split(/(\s+)/);
  const words: { i: number; pre: string; core: string; post: string }[] = [];
  toks.forEach((t, i) => {
    if (!/^\s*$/.test(t)) {
      const m = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/u.exec(t)!;
      words.push({ i, pre: m[1], core: m[2], post: m[3] });
    }
  });
  /** `short`: a short name in a place where it fits, which may differ by a letter more ("Quinn" for "Qwen"). */
  const like = (span: string, n: (typeof list)[number], short = false) => {
    const l = lettersOf(span);
    if (l === n.letters || known.has(l) || l.length < 3) return false;
    const s = soundOf(span),
      long = n.letters.length >= 9;
    const sd = distance(s, n.sound),
      ld = distance(l, n.letters);
    return long ? sd <= 1 && ld <= 3 : sd === 0 && ld <= (short ? 3 : 2);
  };
  for (let w = 0; w < words.length; w++) {
    const first = words[w];
    if (!/^\p{Lu}/u.test(first.core) || /\d/.test(first.core)) continue;
    let done = false;
    // Two or three words heard for one name ("Arc Marshall", "Git Hub"): the longest that fits.
    for (let n = Math.min(3, words.length - w); n >= 1 && !done; n--) {
      const span = words.slice(w, w + n);
      if (
        span.slice(0, -1).some((x) => x.post) ||
        span.slice(1).some((x) => x.pre) ||
        span.some((x) => /\d/.test(x.core))
      )
        continue;
      // (A name already written right, with a word after it, is two words: "the Quartermaster app".)
      if (n > 1 && span.some((x) => known.has(lettersOf(x.core)))) continue;
      const said = span.map((x) => x.core).join(" ");
      for (const name of list) {
        const next = words[w + n];
        const short = name.letters.length <= 5,
          fits = !!name.model && !!next && !span[n - 1].post && MODEL_WORD.test(next.core);
        const exact = n > 1 && lettersOf(said) === name.letters;
        // (Heard as two or three words: only a long name, or the very letters of one.)
        if (!exact && ((n > 1 && name.letters.length < 9) || !like(said, name, short && fits))) continue;
        if (short && !fits) continue;
        toks[first.i] = first.pre + name.word + span[n - 1].post;
        for (const x of span.slice(1)) {
          toks[x.i] = "";
          toks[x.i - 1] = "";
        }
        w += n - 1;
        done = true;
        break;
      }
    }
    // A model's name run into "Modell" ("Quenmodell", "Quinn-Modell").
    const c = !done && COMPOUND.exec(first.core);
    if (c) {
      const name = list.find((n) => n.model && like(c[1], n, true));
      if (name) toks[first.i] = `${first.pre}${name.word}-${c[3].charAt(0).toUpperCase()}${c[3].slice(1)}${first.post}`;
    }
  }
  return toks.join("");
}
