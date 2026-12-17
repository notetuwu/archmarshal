// One word into phonemes the way Misaki does it: looked up in the dictionaries (gold, then silver), spelled out, or
// made from a word that is in them (-s, -ed, -ing, stress moved for its place in the sentence).
import {
  applyStress,
  type Ctx,
  type Entry,
  type Found,
  isAlpha,
  isLexChar,
  type Lexicon,
  lower,
  PRIMARY,
  SECONDARY,
  SYMBOLS,
  upper,
  US_TAUS,
} from "./rules";

export class Words {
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
