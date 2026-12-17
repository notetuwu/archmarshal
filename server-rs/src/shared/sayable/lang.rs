// Which language a text is in, and where its sentences end (shared by the voice and the page).

str_enum! {
    pub enum Lang { En = "en", De = "de" }
}
impl Lang {
    pub fn is_de(self) -> bool {
        self == Lang::De
    }
}

/// Which language a piece of text is in, for the voice: German when it looks German, else English. `around`: the
/// language of the text around it, taken when this piece has too few words to go by ("1.964,55 € netto.").
pub fn language_of(text: &str, around: Option<Lang>) -> Lang {
    let _ = (text, around);
    todo!()
}
/// Where a sentence ends (see SENTENCE_END in the TypeScript).
pub fn sentence_end() -> &'static regress::Regex {
    todo!()
}
/// The same, as a search for every end in a text that goes on after it, the space after it not counted in.
pub fn sentence_ends() -> &'static regress::Regex {
    todo!()
}
