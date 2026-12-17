// A whole text into Kokoro's phonemes: tokens looked up word by word, the app's own words first, the network's guess
// last, with stress and the little words ("a", "the", "to") said by what follows.
import { OWN_WORDS } from "./own-words";
import { applyStress, type Ctx, type Found, type Guess, type Lexicon, lower, PRIMARY, PUNCTS } from "./rules";
import { DIGITS, JUNK, OWN_LOWER, SUBTOKEN, tokens, vowelAhead, weight } from "./tokens";
import { Words } from "./words";

/** Text (sayable already: no digits) as Kokoro's phonemes, in the voice's accent. `ownWords`: false for the words
 *  OWN_WORDS says another word for (they aren't looked up again). */
export function phonemize(text: string, lex: Lexicon, guess: Guess, ownWords = true): string {
  const w = new Words(lex);
  const own = (word: string, _ctx: Ctx): Found => {
    if (!ownWords) return null;
    const find = (x: string) => OWN_WORDS[x] ?? OWN_LOWER.get(lower(x));
    const as = (said: string | [string, string]) =>
      Array.isArray(said)
        ? said[lex.british ? 0 : 1]
        : phonemize(said, lex, guess, false).replace(/[.!?]$/, "") || null;
    const said = find(word);
    if (said !== undefined) return as(said);
    // ("Archmarshal's", "Qwens".)
    const stem = /^(.+?)(?:'s|’s|s)$/.exec(word)?.[1],
      s = stem ? find(stem) : undefined;
    return s !== undefined ? w.s(as(s)) : null;
  };
  const one = (word: string, ctx: Ctx): string => {
    const o = own(word, ctx);
    if (o) return o;
    const k = w.say(word, ctx);
    if (k !== null) return k;
    if (/^\d+$/.test(word)) return [...word].map((d) => w.say(DIGITS[+d], ctx) || "").join(" ");
    // (Not in the dictionaries: guessed, its letters stripped of accents first.)
    const plain = word
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z'.-]/g, "");
    return (plain && guess(plain)) || "";
  };
  const toks = tokens(text);
  for (const t of toks) {
    if (PUNCTS.has(t.text) || t.text === "(" || t.text === ")") {
      t.ps = t.text;
      continue;
    }
    if (t.text === "-" || t.text === "–" || t.text === "—") {
      t.ps = "—";
      continue;
    }
    if ([...t.text].every((c) => !/[\p{L}\d]/u.test(c))) {
      t.ps = [...t.text].filter((c) => PUNCTS.has(c)).join("");
      continue;
    }
    const parts = [...t.text.matchAll(SUBTOKEN)].map((m) => m[0]);
    if (
      parts.length > 1 &&
      !(ownWords && OWN_LOWER.has(lower(t.text).replace(/(?:'s|’s|s)$/, ""))) &&
      !(ownWords && OWN_LOWER.has(lower(t.text))) &&
      !/^(?:\p{L}\.){2,}$/u.test(t.text)
    )
      t.group = parts.map((p) => ({ text: p, space: "", ps: null }));
  }
  // From the end to the start, so each word knows what follows it (a vowel: "the apple", "to it").
  let ctx: Ctx = { futureVowel: null, futureTo: false };
  for (let i = toks.length - 1; i >= 0; i--) {
    const t = toks[i];
    if (t.ps !== null) {
      ctx = { futureVowel: vowelAhead(t.ps, ctx.futureVowel), futureTo: false };
      continue;
    }
    if (!t.group) {
      t.ps = one(t.text, ctx);
    } else {
      // A word in pieces: the longest run of pieces the lexicon knows, from the right; a piece it doesn't know is guessed.
      const g = t.group;
      let left = 0,
        right = g.length;
      while (left < right) {
        const text = g
          .slice(left, right)
          .map((x) => x.text)
          .join("");
        const ps = right - left === g.length || right - left > 1 ? (own(text, ctx) ?? w.say(text, ctx)) : null;
        if (ps !== null && right - left > 1) {
          g[left].ps = ps;
          for (const x of g.slice(left + 1, right)) x.ps = "";
          ctx = { futureVowel: vowelAhead(ps, ctx.futureVowel), futureTo: false };
          right = left;
          left = 0;
        } else if (left + 1 < right) left++;
        else {
          right--;
          const x = g[right];
          x.ps = [...x.text].every((c) => JUNK.has(c)) ? "" : one(x.text, ctx);
          if (x.ps) ctx = { futureVowel: vowelAhead(x.ps, ctx.futureVowel), futureTo: false };
          left = 0;
        }
      }
      // (Two stressed pieces: the lighter ones lose their main stress, as in "well-known".)
      const said = g.filter((x) => x.ps);
      const marked = said.map((x, k) => ({ p: x.ps!.includes(PRIMARY) ? 1 : 0, wgt: weight(x.ps!), k }));
      if (marked.length === 2 && said[0].text.length === 1) said[1].ps = applyStress(said[1].ps, -0.5);
      else if (marked.length >= 2 && marked.reduce((n, m) => n + m.p, 0) > Math.floor((marked.length + 1) / 2)) {
        for (const m of [...marked]
          .sort((a, b) => a.p - b.p || a.wgt - b.wgt || a.k - b.k)
          .slice(0, Math.floor(marked.length / 2)))
          said[m.k].ps = applyStress(said[m.k].ps, -0.5);
      }
      t.ps = g
        .map((x) => x.ps || "")
        .filter(Boolean)
        .join(" ");
    }
    ctx = { futureVowel: vowelAhead(t.ps || "", ctx.futureVowel), futureTo: /^(to|To)$/.test(t.text) };
  }
  let out = "";
  for (const t of toks) {
    if (t.ps) out += t.ps;
    out += t.space;
  }
  // (Kokoro 1.0 was trained without the American tap and glottal stop: Misaki's own last step.)
  return out
    .replace(/\s+/g, " ")
    .replace(/ ([,.;:!?…”)])/g, "$1")
    .trim()
    .replaceAll("ɾ", "T")
    .replaceAll("ʔ", "t");
}
