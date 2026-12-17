// Names in the order people expect: Intl.Collator(undefined, { numeric: true, sensitivity: "base" }). Case and accents
// don't count, "2" comes before "10", signs before digits before letters.
use std::cmp::Ordering;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

pub fn compare(a: &str, b: &str) -> Ordering {
    let (a, b) = (key(a), key(b));
    let (mut i, mut j) = (0, 0);
    while i < a.len() && j < b.len() {
        if a[i].is_ascii_digit() && b[j].is_ascii_digit() {
            let (x, y) = (run(&a, &mut i), run(&b, &mut j));
            match x.len().cmp(&y.len()).then_with(|| x.cmp(&y)) {
                Ordering::Equal => continue,
                o => return o,
            }
        }
        match (rank(a[i]), a[i]).cmp(&(rank(b[j]), b[j])) {
            Ordering::Equal => (i, j) = (i + 1, j + 1),
            o => return o,
        }
    }
    (a.len() - i).cmp(&(b.len() - j))
}
fn key(s: &str) -> Vec<char> {
    s.nfd().filter(|c| !is_combining_mark(*c)).flat_map(char::to_lowercase).collect()
}
/// A run of digits without the zeros before it.
fn run(c: &[char], i: &mut usize) -> Vec<char> {
    let from = *i;
    while *i < c.len() && c[*i].is_ascii_digit() {
        *i += 1;
    }
    c[from..*i].iter().copied().skip_while(|c| *c == '0').collect()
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

#[cfg(test)]
mod tests {
    #[test]
    fn orders_names() {
        let mut v = vec!["b10", "B2", "_x", "é", "f", "a-1", "a 1", "1"];
        v.sort_by(|a, b| super::compare(a, b));
        assert_eq!(v, ["_x", "1", "a 1", "a-1", "b2".to_uppercase().as_str(), "b10", "é", "f"]);
    }
}
