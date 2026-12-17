// a.localeCompare(b) as Node has it with no options: case and accents count only when all else is the same
// (lowercase first), digits one by one ("10" before "2"), signs before digits before letters.
use std::cmp::Ordering;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

pub fn locale_compare(a: &str, b: &str) -> Ordering {
    let (x, y) = (base(a), base(b));
    for (c, d) in x.iter().zip(&y) {
        match (rank(*c), *c).cmp(&(rank(*d), *d)) {
            Ordering::Equal => {}
            o => return o,
        }
    }
    x.len().cmp(&y.len()).then_with(|| {
        // (Then accents, then case: lowercase before uppercase.)
        let accents = |s: &str| s.nfd().collect::<String>().to_lowercase();
        accents(a).cmp(&accents(b)).then_with(|| {
            let case = |s: &str| s.chars().map(|c| (c.is_uppercase(), c)).collect::<Vec<_>>();
            case(a).cmp(&case(b))
        })
    })
}
fn base(s: &str) -> Vec<char> {
    s.nfd().filter(|c| !is_combining_mark(*c)).flat_map(char::to_lowercase).collect()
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
