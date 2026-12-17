// Misaki's rules, shared by its parts: the dictionaries' shapes, the sound and letter sets, and how stress is moved.

export type Entry = string | Record<string, string | null>;
export type Dict = Record<string, Entry>;
export interface Lexicon {
  british: boolean;
  gold: Dict;
  silver: Dict;
}
/** A word's phonemes guessed (the network), or null. */
export type Guess = (word: string) => string | null;

export const PRIMARY = "ˈ",
  SECONDARY = "ˌ";
export const VOWELS = new Set("AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ");
export const CONSONANTS = new Set("bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ");
export const US_TAUS = new Set("AIOWYiuæɑəɛɪɹʊʌ");
export const PUNCTS = new Set(';:,.!?—…"“”');
export const NON_QUOTE_PUNCTS = new Set(";:,.!?—…");
export const SYMBOLS: Record<string, string> = { "%": "percent", "&": "and", "+": "plus", "@": "at" };
export const DIPHTHONGS = new Set("AIOQWYʤʧ");
export const isLexChar = (c: string) => c === "'" || c === "-" || /[A-Za-z]/.test(c);
export const isAlpha = (w: string) => /^\p{L}+$/u.test(w);
export const lower = (w: string) => w.toLowerCase(),
  upper = (w: string) => w.toUpperCase();
export const capitalize = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

/** The dictionaries as Misaki grows them: "Paris" found as "paris" and the other way round. */
export function lexicon(gold: Dict, silver: Dict, british: boolean): Lexicon {
  const grow = (d: Dict): Dict => {
    const e: Dict = {};
    for (const [k, v] of Object.entries(d)) {
      if (k.length < 2) continue;
      if (k === lower(k)) {
        if (k !== capitalize(k)) e[capitalize(k)] = v;
      } else if (k === capitalize(k)) e[lower(k)] = v;
    }
    return Object.assign(e, d);
  };
  return { british, gold: grow(gold), silver: grow(silver) };
}

export function applyStress(ps: string | null, stress: number | null): string | null {
  if (ps === null || stress === null) return ps;
  const has = (s: string) => ps.includes(s),
    hasVowel = [...ps].some((c) => VOWELS.has(c));
  // (A stress mark moved to just before the vowel it belongs to.)
  const restress = (p: string) => {
    const chars = [...p],
      keyed = chars.map((c, i) => ({ c, k: i }));
    chars.forEach((c, i) => {
      if (c === PRIMARY || c === SECONDARY) {
        const j = chars.findIndex((v, n) => n > i && VOWELS.has(v));
        if (j >= 0) keyed[i].k = j - 0.5;
      }
    });
    return keyed
      .sort((a, b) => a.k - b.k)
      .map((x) => x.c)
      .join("");
  };
  if (stress < -1) return ps.replaceAll(PRIMARY, "").replaceAll(SECONDARY, "");
  if (stress === -1 || ((stress === 0 || stress === -0.5) && has(PRIMARY)))
    return ps.replaceAll(SECONDARY, "").replaceAll(PRIMARY, SECONDARY);
  if ((stress === 0 || stress === 0.5 || stress === 1) && !has(PRIMARY) && !has(SECONDARY))
    return hasVowel ? restress(SECONDARY + ps) : ps;
  if (stress >= 1 && !has(PRIMARY) && has(SECONDARY)) return ps.replaceAll(SECONDARY, PRIMARY);
  if (stress > 1 && !has(PRIMARY) && !has(SECONDARY)) return hasVowel ? restress(PRIMARY + ps) : ps;
  return ps;
}

export interface Ctx {
  futureVowel: boolean | null;
  futureTo: boolean;
}
export type Found = string | null;
