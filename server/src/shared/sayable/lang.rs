// Which language a text is in, and where its sentences end (shared by the voice and the page).
use std::sync::LazyLock;

str_enum! {
    pub enum Lang { En = "en", De = "de" }
}
impl Lang {
    pub fn is_de(self) -> bool {
        self == Lang::De
    }
}

const GERMAN: &str = r"\b(und|der|die|das|ist|nicht|ich|ein|eine|mit|auf|für|den|dem|sich|auch|es|zu|von|wir|sie|du|wie|kann|wird|sind|oder|aber|noch|nur|schon|hier|wenn|dass|bitte|danke|im|bis|uhr|dann|waren|hat|hast|habe|haben|mehr|sehr|dein|deine|deiner|deinen|mein|meine|über|nach|bei|vom|zum|zur|des|einen|einem|keine|kein|jetzt|heute|ihre|ihren|ihrem|kommt|gibt|wurde|wurden|werden|alle|diese|dieser|gestern|morgen|januar|februar|märz|mai|juni|juli|oktober|dezember)\b";
const ENGLISH: &str = r"\b(the|and|is|are|not|you|with|for|this|that|of|to|it|was|be|have|can|will|or|but|on|in|what|your|from|were|which|there|has|had|would|should|been|they|their|we|our|just|now|about|january|february|march|may|june|july|october|december)\b";

/// Which language a piece of text is in, for the voice: German when it looks German, else English. `around`: the
/// language of the text around it, taken when this piece has too few words to go by ("1.964,55 € netto.").
pub fn language_of(text: &str, around: Option<Lang>) -> Lang {
    let umlaut = text.contains(['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü']);
    let de = rx!(GERMAN, "i").find_iter(text).count() + if umlaut { 2 } else { 0 };
    let en = rx!(ENGLISH, "i").find_iter(text).count();
    if let Some(a) = around {
        if de.abs_diff(en) < 2 {
            return a;
        }
    }
    if de > en { Lang::De } else { Lang::En }
}

const MONTH_WORDS: &str = "January|February|March|April|May|June|July|August|September|October|November|December|Januar|Februar|März|Mai|Juni|Juli|Oktober|Dezember|Jan|Feb|Mar|Mär|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Okt|Nov|Dec|Dez";
/// What both searches share: up to the space after a sentence's end.
const END: &str = r#"(?<!\b(?:Mr|Mrs|Ms|Dr|Prof|St|vs|etc|e\.g|i\.e|bzw|ca|Nr|No|Abs|usw|inkl|incl|approx|evtl|ggf|vgl|bzgl|Tel|Str|Mio|Mrd|Tsd|[A-Za-zÄÖÜäöü])\.)(?<!\b\d{1,2}\.(?=\s+(?:MONTHS)\b))(?<!\b(?:[Aa]m|[Ii]m|[Vv]om|[Zz]um|[Zz]ur|[Bb]eim|[Dd]er|[Dd]ie|[Dd]as|[Dd]em|[Dd]en|[Dd]es|[Bb]is|[Ss]eit|[Aa]b|[Jj]ede[nmrs]?)\s+\d{1,3}\.)(?<=[.!?…]["')\]]*)\s+"#;

/// Where a sentence ends: after . ! ? or … (and a closing quote or bracket), before what doesn't go on in small
/// letters; not after an abbreviation ("e.g.", "z. B.", "Nr.", a single letter), not in "am 3. Oktober" or "das 2.
/// Angebot"; and at every line's end. The same on the page (src/voice/speak/, pace.ts) and on the server.
pub fn sentence_end() -> &'static regress::Regex {
    static R: LazyLock<regress::Regex> = LazyLock::new(|| {
        let p = format!(r"{}(?=[^a-zäöü])|\n+", END.replace("MONTHS", MONTH_WORDS));
        regress::Regex::new(&p).expect("SENTENCE_END")
    });
    &R
}
/// The same, as a search for every end in a text that goes on after it (`g`), the space after it not counted in.
pub fn sentence_ends() -> &'static regress::Regex {
    static R: LazyLock<regress::Regex> = LazyLock::new(|| {
        let p = format!(r"{}(?=[^a-zäöü\s])", END.replace("MONTHS", MONTH_WORDS));
        regress::Regex::new(&p).expect("SENTENCE_ENDS")
    });
    &R
}
