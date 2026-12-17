// English text as the sounds Kokoro is given (server/kokoro.ts): Kokoro reads phonemes, not letters.
//
// This is a port to TypeScript of the English part of Misaki, the phonemiser Kokoro was trained with (hexgrad/misaki,
// Apache-2.0, en.py): each word is looked up in its dictionaries, "gold" then "silver", British or American by the
// voice's accent (with -s, -ed and -ing made from a word that is in them); a word that isn't there is guessed by
// Misaki's own fallback, a very small network trained on those dictionaries (PeterReid/graphemes_to_phonemes_en_gb and
// _us, Apache-2.0, a BART of 750 000 weights, run here by hand: below). The dictionaries and the network are
// downloads, with the voice (into data/voice/kokoro/); nothing of eSpeak is used.
//
// Where it differs from Misaki: it has no grammar model (spaCy), so a word spelled the same for two meanings ("read",
// "live") is said its usual way, and "a", "the", "to", "in" are told apart by what follows. Numbers never reach it:
// shared/sayable.ts has made them words before. Words of the app's own that the dictionaries lack or get wrong are in
// OWN_WORDS.

// ---- The app's own words --------------------------------------------------------------------------------------------

/** How words the dictionaries lack or get wrong are said, the app's own first: either other words that the
 *  dictionaries have ("read me"), or phonemes, [British, American] (Misaki's: ˈ before the stressed vowel, A I O Q W Y
 *  for the vowels of "day", "high", American "go", British "go", "how", "boy"). Looked up as written, then in any case;
 *  "Archmarshal's" and "Qwens" are made from them. Checked by ear (the recogniser) and by what the network guessed. */
export const OWN_WORDS: Record<string, string | [string, string]> = {
  Archmarshal: ["ˌɑːʧmˈɑːʃᵊl", "ˌɑɹʧmˈɑɹʃᵊl"],
  Qwen: ["kwˈɛn", "kwˈɛn"],
  Lindau: ["lˈɪndW", "lˈɪndW"],
  Ollama: ["ɒlˈɑːmə", "ɑlˈɑmə"],
  Kokoro: ["kəkˈɔːɹQ", "kəkˈɔɹO"],
  Gmail: "G mail",
  GitHub: "git hub",
  JSON: ["ʤˈAsən", "ʤˈAsən"],
  JavaScript: "java script",
  localhost: "local host",
  README: "read me",
  npm: "N P M",
  ONNX: ["ˈɒnᵊks", "ˈɑnᵊks"],
  Ctrl: "control",
  Kubernetes: ["kˌuːbənˈɛtiːz", "kˌubəɹnˈɛTiz"],
  Vite: ["vˈiːt", "vˈit"],
  nginx: "engine X",
  macOS: "mac O S",
};

// ---- Misaki's rules ----------------------------------------------------------------------------------------------------

type Entry = string | Record<string, string | null>;
export type Dict = Record<string, Entry>;
export interface Lexicon {
  british: boolean;
  gold: Dict;
  silver: Dict;
}
/** A word's phonemes guessed (the network), or null. */
export type Guess = (word: string) => string | null;

const PRIMARY = "ˈ",
  SECONDARY = "ˌ";
const VOWELS = new Set("AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ");
const CONSONANTS = new Set("bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ");
const US_TAUS = new Set("AIOWYiuæɑəɛɪɹʊʌ");
const PUNCTS = new Set(';:,.!?—…"“”');
const NON_QUOTE_PUNCTS = new Set(";:,.!?—…");
const SYMBOLS: Record<string, string> = { "%": "percent", "&": "and", "+": "plus", "@": "at" };
const DIPHTHONGS = new Set("AIOQWYʤʧ");
const isLexChar = (c: string) => c === "'" || c === "-" || /[A-Za-z]/.test(c);
const isAlpha = (w: string) => /^\p{L}+$/u.test(w);
const lower = (w: string) => w.toLowerCase(),
  upper = (w: string) => w.toUpperCase();
const capitalize = (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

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

function applyStress(ps: string | null, stress: number | null): string | null {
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

interface Ctx {
  futureVowel: boolean | null;
  futureTo: boolean;
}
type Found = string | null;

class Words {
  constructor(private lex: Lexicon) {}

  /** A word spelled out, letter by letter ("GPU", "p.m."). */
  spelled(word: string): Found {
    const ps: string[] = [];
    for (const c of word) {
      if (!/\p{L}/u.test(c)) continue;
      const p = this.lex.gold[upper(c)];
      if (typeof p !== "string") return null;
      ps.push(p);
    }
    const s = applyStress(ps.join(""), 0)!,
      i = s.lastIndexOf(SECONDARY);
    return i < 0 ? s : s.slice(0, i) + PRIMARY + s.slice(i + 1);
  }

  special(word: string, stress: number | null, ctx: Ctx): Found | undefined {
    const g = this.lex.gold;
    if (word in SYMBOLS) return this.lookup(SYMBOLS[word], null, ctx);
    if (
      /\./.test(word.replace(/^\.+|\.+$/g, "")) &&
      isAlpha(word.replaceAll(".", "")) &&
      Math.max(...word.split(".").map((p) => p.length)) < 3
    )
      return this.spelled(word);
    // ("a" before a word is the article; alone, "plan A", the letter.)
    if (word === "a" || word === "A") return ctx.futureVowel !== null ? "ɐ" : "ˈA";
    if (word === "am" || word === "Am" || word === "AM")
      return ctx.futureVowel === null || word !== "am" || (stress && stress > 0) ? (g.am as string) : "ɐm";
    if (word === "an" || word === "An") return "ɐn";
    if (word === "I") return `${SECONDARY}I`;
    if (word === "to" || word === "To")
      return ctx.futureVowel === null ? (g.to as string) : ctx.futureVowel ? "tʊ" : "tə";
    if (word === "in" || word === "In") return (ctx.futureVowel === null ? PRIMARY : "") + "ɪn";
    if (word === "the" || word === "The") return ctx.futureVowel === true ? "ði" : "ðə";
    if (/^(used|Used|USED)$/.test(word)) {
      const u = g.used as Record<string, string>;
      return ctx.futureTo ? u.VBD : u.DEFAULT;
    }
    return undefined;
  }

  known(word: string): boolean {
    const { gold, silver } = this.lex;
    if (word in gold || word in SYMBOLS || word in silver) return true;
    if (!isAlpha(word) || ![...word].every(isLexChar)) return false;
    if (word.length === 1) return true;
    if (word === upper(word) && lower(word) in gold) return true;
    return word.slice(1) === upper(word.slice(1));
  }

  lookup(word: string, stress: number | null, ctx: Ctx | null): Found {
    if (word === upper(word) && !(word in this.lex.gold)) word = lower(word);
    let ps: Entry | null | undefined = this.lex.gold[word];
    if (ps === undefined) ps = this.lex.silver[word];
    if (ps && typeof ps === "object")
      ps = (ctx && ctx.futureVowel === null && "None" in ps ? ps.None : ps.DEFAULT) ?? ps.DEFAULT ?? null;
    if (ps === undefined || ps === null) return this.spelled(word);
    return applyStress(ps as string, stress);
  }

  s(stem: Found): Found {
    if (!stem) return null;
    const last = stem[stem.length - 1];
    if ("ptkfθ".includes(last)) return `${stem}s`;
    if ("szʃʒʧʤ".includes(last)) return `${stem}${this.lex.british ? "ɪ" : "ᵻ"}z`;
    return `${stem}z`;
  }
  stemS(word: string, stress: number | null, ctx: Ctx | null): Found {
    if (word.length < 3 || !word.endsWith("s")) return null;
    let stem: string;
    if (!word.endsWith("ss") && this.known(word.slice(0, -1))) stem = word.slice(0, -1);
    else if (
      (word.endsWith("'s") || (word.length > 4 && word.endsWith("es") && !word.endsWith("ies"))) &&
      this.known(word.slice(0, -2))
    )
      stem = word.slice(0, -2);
    else if (word.length > 4 && word.endsWith("ies") && this.known(`${word.slice(0, -3)}y`))
      stem = `${word.slice(0, -3)}y`;
    else return null;
    return this.s(this.lookup(stem, stress, ctx));
  }
  private ed(stem: Found): Found {
    if (!stem) return null;
    const last = stem[stem.length - 1],
      b = this.lex.british;
    if ("pkfθʃsʧ".includes(last)) return `${stem}t`;
    if (last === "d") return `${stem}${b ? "ɪ" : "ᵻ"}d`;
    if (last !== "t") return `${stem}d`;
    if (b || stem.length < 2) return `${stem}ɪd`;
    if (US_TAUS.has(stem[stem.length - 2])) return `${stem.slice(0, -1)}ɾᵻd`;
    return `${stem}ᵻd`;
  }
  stemEd(word: string, stress: number | null, ctx: Ctx | null): Found {
    if (word.length < 4 || !word.endsWith("d")) return null;
    let stem: string;
    if (!word.endsWith("dd") && this.known(word.slice(0, -1))) stem = word.slice(0, -1);
    else if (word.length > 4 && word.endsWith("ed") && !word.endsWith("eed") && this.known(word.slice(0, -2)))
      stem = word.slice(0, -2);
    else return null;
    return this.ed(this.lookup(stem, stress, ctx));
  }
  private ing(stem: Found): Found {
    if (!stem) return null;
    const last = stem[stem.length - 1];
    if (this.lex.british) {
      if ("əː".includes(last)) return null;
    } else if (stem.length > 1 && last === "t" && US_TAUS.has(stem[stem.length - 2])) return `${stem.slice(0, -1)}ɾɪŋ`;
    return `${stem}ɪŋ`;
  }
  stemIng(word: string, stress: number | null, ctx: Ctx | null): Found {
    if (word.length < 5 || !word.endsWith("ing")) return null;
    let stem: string;
    if (word.length > 5 && this.known(word.slice(0, -3))) stem = word.slice(0, -3);
    else if (this.known(`${word.slice(0, -3)}e`)) stem = `${word.slice(0, -3)}e`;
    else if (word.length > 5 && /([bcdgklmnprstvxz])\1ing$|cking$/.test(word) && this.known(word.slice(0, -4)))
      stem = word.slice(0, -4);
    else return null;
    return this.ing(this.lookup(stem, stress, ctx));
  }

  word(word: string, stress: number | null, ctx: Ctx): Found {
    const sp = this.special(word, stress, ctx);
    if (sp !== undefined) return sp;
    const wl = lower(word),
      { gold, silver } = this.lex;
    if (
      word.length > 1 &&
      isAlpha(word.replaceAll("'", "")) &&
      word !== wl &&
      !(word in gold) &&
      !(word in silver) &&
      (word === upper(word) || word.slice(1) === lower(word.slice(1))) &&
      (wl in gold ||
        wl in silver ||
        this.stemS(wl, stress, ctx) ||
        this.stemEd(wl, stress, ctx) ||
        this.stemIng(wl, stress, ctx))
    )
      word = wl;
    if (this.known(word)) return this.lookup(word, stress, ctx);
    if (word.endsWith("s'") && this.known(`${word.slice(0, -2)}'s`))
      return this.lookup(`${word.slice(0, -2)}'s`, stress, ctx);
    if (word.endsWith("'") && this.known(word.slice(0, -1))) return this.lookup(word.slice(0, -1), stress, ctx);
    return (
      this.stemS(word, stress, ctx) ??
      this.stemEd(word, stress, ctx) ??
      this.stemIng(word, stress === null ? 0.5 : stress, ctx)
    );
  }

  /** A word as Misaki's lexicon says it: capitals give it stress ("Hello" a little, "HELLO" fully). */
  say(word: string, ctx: Ctx): Found {
    word = word.replace(/[‘’]/g, "'").normalize("NFKC");
    const stress = word === lower(word) ? null : word === upper(word) ? 2 : 0.5;
    const ps = this.word(word, stress, ctx);
    if (ps !== null) return ps;
    return null;
  }
}

// ---- Text into words, and words into phonemes -----------------------------------------------------------------------

/** Pieces of a word, as Misaki cuts them: "well-known" in "well", "-", "known"; "iPhone" in "i", "Phone". */
const SUBTOKEN =
  /^['‘’]+|\p{Lu}(?=\p{Lu}\p{Ll})|(?:^-)?(?:\d?[,.]?\d)+|[-_]+|['‘’]{2,}|\p{L}*?(?:['‘’]\p{L})*?\p{Ll}(?=\p{Lu})|\p{L}+(?:['‘’]\p{L})*|[^-_\p{L}'‘’\d]|['‘’]+$/gu;
const JUNK = new Set("',-._‘’/");
const DIGITS = "zero one two three four five six seven eight nine".split(" ");

interface Tok {
  text: string;
  space: string;
  ps: string | null;
  group?: Tok[];
}

/** The text in tokens: punctuation of its own, words (and the pieces of a word written as one, "Archmarshal's",
 *  "well-known", "p.m."), each with the space after it. */
function tokens(text: string): Tok[] {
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

const vowelAhead = (ps: string, was: boolean | null): boolean | null => {
  for (const c of ps) {
    if (NON_QUOTE_PUNCTS.has(c)) return null;
    if (VOWELS.has(c)) return true;
    if (CONSONANTS.has(c)) return false;
  }
  return was;
};
const weight = (ps: string) => [...ps].reduce((n, c) => n + (DIPHTHONGS.has(c) ? 2 : 1), 0);

const OWN_LOWER = new Map(Object.entries(OWN_WORDS).map(([k, v]) => [lower(k), v]));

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

// ---- The guess: Misaki's fallback network, run by hand ---------------------------------------------------------------
//
// A BART with one layer each side, one attention head, 128 wide: letters in, phonemes out, one at a time. Small enough
// that plain loops take a millisecond or two a word, so it needs no engine.

interface Net {
  d: number;
  ffn: number;
  w: Map<string, Float32Array>;
  letters: string;
  sounds: string;
  maxPos: number;
}

/** The network from its files: model.safetensors and config.json (its letters and sounds). */
export function loadGuess(
  safetensors: Buffer,
  config: {
    d_model: number;
    encoder_ffn_dim: number;
    grapheme_chars: string;
    phoneme_chars: string;
    max_position_embeddings: number;
  },
): Guess {
  const n = Number(safetensors.readBigUInt64LE(0)),
    head = JSON.parse(safetensors.subarray(8, 8 + n).toString("utf8"));
  const w = new Map<string, Float32Array>();
  for (const [k, v] of Object.entries<any>(head)) {
    if (k === "__metadata__" || v.dtype !== "F32") continue;
    const [a, b] = v.data_offsets as [number, number],
      bytes = safetensors.subarray(8 + n + a, 8 + n + b);
    w.set(k, new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)));
  }
  const net: Net = {
    d: config.d_model,
    ffn: config.encoder_ffn_dim,
    w,
    letters: config.grapheme_chars,
    sounds: config.phoneme_chars,
    maxPos: config.max_position_embeddings,
  };
  const cache = new Map<string, string | null>();
  return (word) => {
    if (cache.has(word)) return cache.get(word)!;
    let r: string | null = null;
    try {
      r = run(net, word);
    } catch {
      r = null;
    }
    if (cache.size > 2000) cache.clear();
    cache.set(word, r);
    return r;
  };
}

function run(net: Net, word: string): string | null {
  const { d, w } = net,
    W = (k: string) => {
      const x = w.get(k);
      if (!x) throw new Error(`${k} is missing`);
      return x;
    };
  const ids = [
    1,
    ...[...word].map((c) => {
      const i = net.letters.indexOf(c);
      return i >= 4 ? i : 3;
    }),
    2,
  ].slice(0, net.maxPos);
  const linear = (x: Float32Array, rows: number, inn: number, outn: number, name: string) => {
    const wt = W(`${name}.weight`),
      b = W(`${name}.bias`),
      y = new Float32Array(rows * outn);
    for (let r = 0; r < rows; r++)
      for (let o = 0; o < outn; o++) {
        let s = b[o];
        const wo = o * inn,
          xr = r * inn;
        for (let i = 0; i < inn; i++) s += wt[wo + i] * x[xr + i];
        y[r * outn + o] = s;
      }
    return y;
  };
  const norm = (x: Float32Array, rows: number, name: string) => {
    const g = W(`${name}.weight`),
      b = W(`${name}.bias`);
    for (let r = 0; r < rows; r++) {
      let m = 0,
        v = 0;
      for (let i = 0; i < d; i++) m += x[r * d + i];
      m /= d;
      for (let i = 0; i < d; i++) {
        const t = x[r * d + i] - m;
        v += t * t;
      }
      const s = 1 / Math.sqrt(v / d + 1e-5);
      for (let i = 0; i < d; i++) x[r * d + i] = (x[r * d + i] - m) * s * g[i] + b[i];
    }
    return x;
  };
  const add = (a: Float32Array, b: Float32Array) => {
    for (let i = 0; i < a.length; i++) a[i] += b[i];
    return a;
  };
  const attend = (x: Float32Array, rows: number, kv: Float32Array, kvRows: number, name: string, causal: boolean) => {
    const q = linear(x, rows, d, d, `${name}.q_proj`),
      k = linear(kv, kvRows, d, d, `${name}.k_proj`),
      v = linear(kv, kvRows, d, d, `${name}.v_proj`);
    const out = new Float32Array(rows * d),
      scale = 1 / Math.sqrt(d);
    for (let r = 0; r < rows; r++) {
      const upto = causal ? r + 1 : kvRows,
        s = new Float32Array(upto);
      let most = -Infinity;
      for (let c = 0; c < upto; c++) {
        let t = 0;
        for (let i = 0; i < d; i++) t += q[r * d + i] * scale * k[c * d + i];
        s[c] = t;
        if (t > most) most = t;
      }
      let sum = 0;
      for (let c = 0; c < upto; c++) {
        s[c] = Math.exp(s[c] - most);
        sum += s[c];
      }
      for (let c = 0; c < upto; c++) {
        const p = s[c] / sum;
        for (let i = 0; i < d; i++) out[r * d + i] += p * v[c * d + i];
      }
    }
    return linear(out, rows, d, d, `${name}.out_proj`);
  };
  const gelu = (x: Float32Array) => {
    for (let i = 0; i < x.length; i++) x[i] = 0.5 * x[i] * (1 + erf(x[i] / Math.SQRT2));
    return x;
  };
  const ffn = (x: Float32Array, rows: number, name: string) =>
    linear(gelu(linear(x, rows, d, net.ffn, `${name}.fc1`)), rows, net.ffn, d, `${name}.fc2`);
  const embed = (toks: number[], side: string) => {
    const e = W("model.shared.weight"),
      p = W(`model.${side}.embed_positions.weight`),
      x = new Float32Array(toks.length * d);
    toks.forEach((t, r) => {
      for (let i = 0; i < d; i++) x[r * d + i] = e[t * d + i] + p[(r + 2) * d + i];
    });
    return norm(x, toks.length, `model.${side}.layernorm_embedding`);
  };
  // The letters, read once.
  const L = ids.length;
  let enc = embed(ids, "encoder");
  enc = norm(
    add(enc, attend(enc, L, enc, L, "model.encoder.layers.0.self_attn", false)),
    L,
    "model.encoder.layers.0.self_attn_layer_norm",
  );
  enc = norm(add(enc, ffn(enc, L, "model.encoder.layers.0")), L, "model.encoder.layers.0.final_layer_norm");
  // The sounds, one after the other, each the likeliest.
  const out = [1],
    shared = W("model.shared.weight"),
    bias = W("final_logits_bias"),
    V = bias.length;
  while (out.length < net.maxPos) {
    const T = out.length;
    let x = embed(out, "decoder");
    x = norm(
      add(x, attend(x, T, x, T, "model.decoder.layers.0.self_attn", true)),
      T,
      "model.decoder.layers.0.self_attn_layer_norm",
    );
    x = norm(
      add(x, attend(x, T, enc, L, "model.decoder.layers.0.encoder_attn", false)),
      T,
      "model.decoder.layers.0.encoder_attn_layer_norm",
    );
    x = norm(add(x, ffn(x, T, "model.decoder.layers.0")), T, "model.decoder.layers.0.final_layer_norm");
    let best = 0,
      most = -Infinity;
    for (let t = 0; t < V; t++) {
      let s = bias[t];
      for (let i = 0; i < d; i++) s += shared[t * d + i] * x[(T - 1) * d + i];
      if (s > most) {
        most = s;
        best = t;
      }
    }
    if (best === 2) break;
    out.push(best);
  }
  return (
    out
      .slice(1)
      .filter((t) => t > 3)
      .map((t) => net.sounds[t] || "")
      .join("") || null
  );
}

/** The error function (Abramowitz and Stegun 7.1.26, close to a ten-millionth): GELU's curve. */
function erf(x: number): number {
  const s = x < 0 ? -1 : 1,
    a = Math.abs(x),
    t = 1 / (1 + 0.3275911 * a);
  return (
    s *
    (1 -
      ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
        t *
        Math.exp(-a * a))
  );
}
