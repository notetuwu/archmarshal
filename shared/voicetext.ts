// Voice input's text where two pieces of it meet (server/voice/; conversation mode's two goes sent as one, Talk.tsx).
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

export { correctNames, soundOf, type KnownName } from "./voice-names";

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
 *  "and", "ich wollte"). Conversation mode waits longer after one (src/voice/listen/, endAfter). */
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
