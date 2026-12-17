// The scan: a sentence in pieces, each said by the first rule that matches there.
use super::lang::Lang;
use serde::Serialize;

/// A piece of a sentence and what's said for it: the sentence's text from `from` to `to` (UTF-16 indexes), said as
/// `say` (the text itself where no rule changed it). Together the pieces cover the sentence.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Said {
    pub from: usize,
    pub to: usize,
    pub say: String,
}
/// A sentence in pieces, each with what's said for it.
pub fn spoken(text: &str, lang: Lang) -> Vec<Said> {
    let _ = (text, lang);
    todo!()
}
pub fn sayable(text: &str, lang: Lang) -> String {
    let _ = (text, lang);
    todo!()
}
pub fn spoken_length(text: &str, lang: Lang) -> usize {
    let _ = (text, lang);
    todo!()
}
pub fn written_at(text: &str, lang: Lang, n: usize) -> usize {
    let _ = (text, lang, n);
    todo!()
}
