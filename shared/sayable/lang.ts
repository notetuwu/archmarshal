// Which language a text is in, and where its sentences end (shared by the voice and the page).
export type Lang = "en" | "de";

// ---- Which language ---------------------------------------------------------------------------------------------------

export const GERMAN =
  /\b(und|der|die|das|ist|nicht|ich|ein|eine|mit|auf|für|den|dem|sich|auch|es|zu|von|wir|sie|du|wie|kann|wird|sind|oder|aber|noch|nur|schon|hier|wenn|dass|bitte|danke|im|bis|uhr|dann|waren|hat|hast|habe|haben|mehr|sehr|dein|deine|deiner|deinen|mein|meine|über|nach|bei|vom|zum|zur|des|einen|einem|keine|kein|jetzt|heute|ihre|ihren|ihrem|kommt|gibt|wurde|wurden|werden|alle|diese|dieser|gestern|morgen|januar|februar|märz|mai|juni|juli|oktober|dezember)\b/gi;
export const ENGLISH =
  /\b(the|and|is|are|not|you|with|for|this|that|of|to|it|was|be|have|can|will|or|but|on|in|what|your|from|were|which|there|has|had|would|should|been|they|their|we|our|just|now|about|january|february|march|may|june|july|october|december)\b/gi;
/** Which language a piece of text is in, for the voice: German when it looks German, else English. `around`: the
 *  language of the text around it, taken when this piece has too few words to go by ("1.964,55 € netto."). */
export function languageOf(text: string, around?: Lang): Lang {
  const de = (text.match(GERMAN) || []).length + (/[äöüßÄÖÜ]/.test(text) ? 2 : 0),
    en = (text.match(ENGLISH) || []).length;
  if (around && Math.abs(de - en) < 2) return around;
  return de > en ? "de" : "en";
}

// ---- Where a sentence ends ------------------------------------------------------------------------------------------

export const MONTH_WORDS =
  "January|February|March|April|May|June|July|August|September|October|November|December|Januar|Februar|März|Mai|Juni|Juli|Oktober|Dezember|Jan|Feb|Mar|Mär|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Okt|Nov|Dec|Dez";
/** Where a sentence ends: after . ! ? or … (and a closing quote or bracket), before what doesn't go on in small
 *  letters; not after an abbreviation ("e.g.", "z. B.", "Nr.", a single letter), not in "am 3. Oktober" or "das 2.
 *  Angebot"; and at every line's end. The same on the page (src/voice/speak/, pace.ts) and on the server. */
export const SENTENCE_END = new RegExp(
  String.raw`(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|bzw|ca|Nr|No|Abs|usw|inkl|incl|approx|evtl|ggf|vgl|bzgl|Tel|Str|Mio|Mrd|Tsd|[A-Za-zÄÖÜäöü])\.)(?<!\b\d{1,2}\.(?=\s+(?:${MONTH_WORDS})\b))(?<!\b(?:[Aa]m|[Ii]m|[Vv]om|[Zz]um|[Zz]ur|[Bb]eim|[Dd]er|[Dd]ie|[Dd]as|[Dd]em|[Dd]en|[Dd]es|[Bb]is|[Ss]eit|[Aa]b|[Jj]ede[nmrs]?)\s+\d{1,3}\.)(?<=[.!?…]["')\]]*)\s+(?=[^a-zäöü])|\n+`,
);
/** The same, as a search for every end in a text that goes on after it (`g`), the space after it not counted in. */
export const SENTENCE_ENDS = new RegExp(
  SENTENCE_END.source.replace(/\|\\n\+$/, "").replace(/\(\?=\[\^a-zäöü\]\)$/, "(?=[^a-zäöü\\s])"),
  "g",
);
