// Paths in the order `a.localeCompare(b)` gives (the root collation, not numeric): case and accents count only when
// nothing else does, lower case first; spaces and signs before digits before letters.
use std::cmp::Ordering;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

pub fn locale_compare(a: &str, b: &str) -> Ordering {
    let (x, y) = (base(a), base(b));
    let primary = x.iter().map(|c| (rank(*c), *c)).cmp(y.iter().map(|c| (rank(*c), *c)));
    primary.then_with(|| accents(a).cmp(&accents(b))).then_with(|| cases(a).cmp(&cases(b)))
}
fn base(s: &str) -> Vec<char> {
    s.nfd().filter(|c| !is_combining_mark(*c)).flat_map(char::to_lowercase).collect()
}
fn accents(s: &str) -> Vec<char> {
    s.nfd().flat_map(char::to_lowercase).collect()
}
/// Lower case before upper case.
fn cases(s: &str) -> Vec<bool> {
    s.chars().map(char::is_uppercase).collect()
}
/// Where a character stands: spaces, then signs in the order ICU has them, digits, letters.
fn rank(c: char) -> usize {
    const SIGNS: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";
    if c.is_whitespace() {
        0
    } else if let Some(i) = SIGNS.find(c) {
        i + 1
    } else if c.is_numeric() {
        900
    } else if c.is_alphabetic() {
        1000
    } else {
        800
    }
}
