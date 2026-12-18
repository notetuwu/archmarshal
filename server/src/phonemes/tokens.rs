// Text into tokens as Misaki cuts it (punctuation, words, the pieces of a word written as one), and small helpers on
// phonemes the sentence-level pass uses.
use super::own_words::{OWN_WORDS, Said};
use super::rules::{consonant, diphthong, lower, non_quote_punct, vowel};
use crate::base::*;
use std::collections::HashMap;
use std::sync::LazyLock;

/// Pieces of a word, as Misaki cuts them: "well-known" in "well", "-", "known"; "iPhone" in "i", "Phone".
pub fn subtokens(text: &str) -> Vec<&str> {
    rx!(
        r"^['‘’]+|\p{Lu}(?=\p{Lu}\p{Ll})|(?:^-)?(?:\d?[,.]?\d)+|[-_]+|['‘’]{2,}|\p{L}*?(?:['‘’]\p{L})*?\p{Ll}(?=\p{Lu})|\p{L}+(?:['‘’]\p{L})*|[^-_\p{L}'‘’\d]|['‘’]+$",
        "u"
    )
    .find_iter(text)
    .map(|m| &text[m.range()])
    .collect()
}
pub fn junk(c: char) -> bool {
    "',-._‘’/".contains(c)
}
pub const DIGITS: [&str; 10] = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

#[derive(Clone, Default)]
pub struct Tok {
    pub text: String,
    pub space: &'static str,
    pub ps: Option<String>,
    pub group: Option<Vec<Tok>>,
}
fn tok(text: impl Into<String>) -> Tok {
    Tok { text: text.into(), ..Tok::default() }
}

/// The text in tokens: punctuation of its own, words (and the pieces of a word written as one, "Archmarshal's",
/// "well-known", "p.m."), each with the space after it.
pub fn tokens(text: &str) -> Vec<Tok> {
    let mut out: Vec<Tok> = Vec::new();
    for m in re!(r"(\S+)(\s*)").captures_iter(text) {
        let mut chunk = &m[1];
        let space = if m[2].is_empty() { "" } else { " " };
        let (mut lead, mut trail) = (Vec::new(), Vec::new());
        while let Some(c) = chunk.chars().next().filter(|c| "(\"“‘'[{¿¡*".contains(*c)) {
            lead.push(tok(c));
            chunk = &chunk[c.len_utf8()..];
        }
        // (A stop after an abbreviation, "p.m.", is the abbreviation's and the sentence's too.)
        let mut core = chunk;
        if re!(r"^(?:\p{L}\.){2,}").find(chunk).is_some_and(|a| a.len() == chunk.len()) {
            if space.is_empty() {
                trail.insert(0, tok("."));
            }
        } else {
            while let Some(c) = core.chars().next_back().filter(|c| ")\"”’']}.,;:!?…*".contains(*c)) {
                trail.insert(0, tok(c));
                core = &core[..core.len() - c.len_utf8()];
            }
        }
        out.extend(lead);
        if !core.is_empty() {
            out.push(tok(core));
        }
        out.extend(trail);
        if let Some(last) = out.last_mut() {
            last.space = space;
        }
    }
    out
}

pub fn vowel_ahead(ps: &str, was: Option<bool>) -> Option<bool> {
    for c in ps.chars() {
        if non_quote_punct(c) {
            return None;
        }
        if vowel(c) {
            return Some(true);
        }
        if consonant(c) {
            return Some(false);
        }
    }
    was
}
pub fn weight(ps: &str) -> usize {
    ps.chars().map(|c| if diphthong(c) { 2 } else { 1 }).sum()
}

/// OWN_WORDS by their lower case.
pub static OWN_LOWER: LazyLock<HashMap<String, &'static Said>> =
    LazyLock::new(|| OWN_WORDS.iter().map(|(k, v)| (lower(k), v)).collect());
pub fn own_word(x: &str) -> Option<&'static Said> {
    OWN_WORDS.iter().find(|(k, _)| *k == x).map(|(_, v)| v).or_else(|| OWN_LOWER.get(&lower(x)).copied())
}
