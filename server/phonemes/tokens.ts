// Text into tokens as Misaki cuts it (punctuation, words, the pieces of a word written as one), and small helpers on
// phonemes the sentence-level pass uses.
import { OWN_WORDS } from "./own-words";
import { CONSONANTS, DIPHTHONGS, lower, NON_QUOTE_PUNCTS, VOWELS } from "./rules";

/** Pieces of a word, as Misaki cuts them: "well-known" in "well", "-", "known"; "iPhone" in "i", "Phone". */
export const SUBTOKEN =
  /^['‘’]+|\p{Lu}(?=\p{Lu}\p{Ll})|(?:^-)?(?:\d?[,.]?\d)+|[-_]+|['‘’]{2,}|\p{L}*?(?:['‘’]\p{L})*?\p{Ll}(?=\p{Lu})|\p{L}+(?:['‘’]\p{L})*|[^-_\p{L}'‘’\d]|['‘’]+$/gu;
export const JUNK = new Set("',-._‘’/");
export const DIGITS = "zero one two three four five six seven eight nine".split(" ");

export interface Tok {
  text: string;
  space: string;
  ps: string | null;
  group?: Tok[];
}

/** The text in tokens: punctuation of its own, words (and the pieces of a word written as one, "Archmarshal's",
 *  "well-known", "p.m."), each with the space after it. */
export function tokens(text: string): Tok[] {
  const out: Tok[] = [];
  for (const m of text.matchAll(/(\S+)(\s*)/g)) {
    let chunk = m[1];
    const space = m[2] ? " " : "";
    const lead: Tok[] = [],
      trail: Tok[] = [];
    while (chunk && /^[("“‘'\[{¿¡*]/.test(chunk) && chunk.length > 0) {
      lead.push({ text: chunk[0], space: "", ps: null });
      chunk = chunk.slice(1);
    }
    // (A stop after an abbreviation, "p.m.", is the abbreviation's and the sentence's too.)
    const abbr = /^(?:\p{L}\.){2,}/u.exec(chunk);
    let core = chunk;
    if (abbr && abbr[0].length === chunk.length) {
      core = chunk;
      if (!space) trail.unshift({ text: ".", space: "", ps: null });
    } else
      while (core && /[)"”’'\]}.,;:!?…*]$/.test(core)) {
        trail.unshift({ text: core[core.length - 1], space: "", ps: null });
        core = core.slice(0, -1);
      }
    out.push(...lead);
    if (core) out.push({ text: core, space: "", ps: null });
    out.push(...trail);
    if (out.length) out[out.length - 1].space = space;
  }
  return out;
}

export const vowelAhead = (ps: string, was: boolean | null): boolean | null => {
  for (const c of ps) {
    if (NON_QUOTE_PUNCTS.has(c)) return null;
    if (VOWELS.has(c)) return true;
    if (CONSONANTS.has(c)) return false;
  }
  return was;
};
export const weight = (ps: string) => [...ps].reduce((n, c) => n + (DIPHTHONGS.has(c) ? 2 : 1), 0);

export const OWN_LOWER = new Map(Object.entries(OWN_WORDS).map(([k, v]) => [lower(k), v]));
