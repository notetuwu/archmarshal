// Voice input's text where two pieces of it meet (server/voice.ts; conversation mode's two goes sent as one, Talk.tsx).
// While the person speaks, the stretches heard one by one are joined; a dictation longer than the model hears at once
// is heard in a few long windows and joined the same way. Each piece comes from the model as a sentence of its own (a
// capital in front, a full stop at the end), so a join in the middle of what was said would read "how much would That
// cost"; and a cut that had to fall inside a word (nobody paused for 14 s) can give its word to both sides.

/** Words that start a sentence only now and then: after a piece that didn't end one, they're written small. (No German
 *  nouns, which keep their capital, and no names.) */
const SMALL = new Set(
  (
    "and but or so because then the a an to of in on at for with from that which who what when where if as is are was were it " +
    "this these those there here my your our his her their me you we they not no just also than about into over after before like do does did " +
    "und oder aber denn dass weil wenn als dann also der die das den dem des ein eine einen einem einer mit von zu im in am an auf für aus bei nach " +
    "noch auch nicht ist sind war waren wie was wo ob es ich du er wir ihr mich mir dich dir uns euch"
  ).split(" "),
);
/** The end of a sentence. */
const ENDS = /[.!?…]["')\]]*$/;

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

/** `a` and then `b`, said in one go. `forced`: the cut between them fell where no pause was, so the word it went
 *  through may be in both: written once. */
export function joinText(a: string, b: string, forced = false): string {
  a = a.trim();
  b = b.trim();
  if (!a || !b) return a || b;
  const aw = a.split(/\s+/),
    bw = b.split(/\s+/);
  const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  if (forced && bare(aw[aw.length - 1]) && bare(aw[aw.length - 1]) === bare(bw[0])) aw.pop();
  if (!aw.length) return b;
  // A piece that ended without its sentence ending: the next one goes on in small letters, and the full stop the model
  // put at the cut (it hears every piece as a sentence) goes when the next piece plainly goes on.
  const last = aw[aw.length - 1],
    first = bw[0],
    firstBare = bare(first);
  const goesOn =
    SMALL.has(firstBare) && /^\p{Lu}\p{Ll}*['’]?\p{Ll}*[,]?$/u.test(first.replace(/[.!?…]+$/, "")) && firstBare !== "i";
  if (goesOn && (!ENDS.test(last) || (forced && /\.$/.test(last) && !/\.\.$/.test(last)))) {
    if (forced) aw[aw.length - 1] = last.replace(/\.$/, "");
    bw[0] = first.charAt(0).toLowerCase() + first.slice(1);
  }
  return `${aw.join(" ")} ${bw.join(" ")}`;
}

/** Words that a sentence hardly ever ends on: after one, more is coming ("I think we should", "I was thinking about",
 *  "and", "ich wollte"). Conversation mode waits longer after one (src/voice/listen.ts, endAfter). */
export const GOES_ON = new Set(
  (
    "and or but so because then the a an to of with that if when uh um erm like " +
    "about for from in on at into my your our his her their should would could must might wanted " +
    "und oder aber also weil dann der die das den dem ein eine einen mit dass wenn äh ähm " +
    "über für von zu im am an auf in mein meine meinen dein deine unser sollte sollten würde würden könnte möchte wollte muss"
  ).split(" "),
);
/** Looks German: a word only German has, or its letters. */
const GERMAN =
  /\b(ich|und|nicht|ist|sind|der|die|das|den|dem|ein|eine|mit|von|für|auf|wie|was|wir|bitte|möchte|wollte|kannst)\b|[äöüß]/iu;

/** What conversation mode heard in two goes because the person paused, sent as one message (Talk.tsx): `a` said first.
 *  The model wrote each as a sentence of its own; where `a` plainly didn't end ("I think we should."), the full stop it
 *  put there goes and `b` goes on in small letters ("I think we should move the release"), never for German, whose
 *  nouns keep their capitals (there only the small words: "und", "die"), and never "I". */
export function joinSaid(a: string, b: string): string {
  a = a.trim();
  b = b.trim();
  if (!a || !b) return a || b;
  const aw = a.split(/\s+/),
    bw = b.split(/\s+/),
    last = aw[aw.length - 1],
    first = bw[0];
  const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  const open = GOES_ON.has(bare(last)) && /^[^.!?…]*\.?$/.test(last.replace(/^[^\p{L}]+/u, "")) && !/\.\.$/.test(last);
  const plainWord = /^\p{Lu}\p{Ll}+['’]?\p{Ll}*[,]?$/u.test(first) && bare(first) !== "i" && !/^i['’]/i.test(first);
  const small = SMALL.has(bare(first)) && plainWord;
  if (plainWord && (open || (small && !ENDS.test(last))) && (small || !GERMAN.test(`${a} ${b}`))) {
    aw[aw.length - 1] = last.replace(/\.$/, "");
    bw[0] = first.charAt(0).toLowerCase() + first.slice(1);
  }
  return `${aw.join(" ")} ${bw.join(" ")}`;
}
