// Misaki's rules, shared by its parts: the dictionaries' shapes, the sound and letter sets, and how stress is moved.
use crate::base::*;
use std::collections::HashMap;

/// A word's entry: its phonemes, or phonemes by the word's use ({ DEFAULT, None, VBD, … }).
pub type Dict = HashMap<String, Value>;
pub struct Lexicon {
    pub british: bool,
    pub gold: Dict,
    pub silver: Dict,
}
/// A word's phonemes guessed (the network), or None.
pub type Guess = Rc<dyn Fn(&str) -> Option<String>>;

pub const PRIMARY: char = 'ˈ';
pub const SECONDARY: char = 'ˌ';
pub fn vowel(c: char) -> bool {
    "AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ".contains(c)
}
pub fn consonant(c: char) -> bool {
    "bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ".contains(c)
}
pub fn us_tau(c: char) -> bool {
    "AIOWYiuæɑəɛɪɹʊʌ".contains(c)
}
pub fn punct(s: &str) -> bool {
    let mut c = s.chars();
    matches!((c.next(), c.next()), (Some(x), None) if ";:,.!?—…\"“”".contains(x))
}
pub fn non_quote_punct(c: char) -> bool {
    ";:,.!?—…".contains(c)
}
pub fn symbol(w: &str) -> Option<&'static str> {
    Some(match w {
        "%" => "percent",
        "&" => "and",
        "+" => "plus",
        "@" => "at",
        _ => return None,
    })
}
pub fn diphthong(c: char) -> bool {
    "AIOQWYʤʧ".contains(c)
}
pub fn is_lex_char(c: char) -> bool {
    c == '\'' || c == '-' || c.is_ascii_alphabetic()
}
pub fn is_alpha(w: &str) -> bool {
    re!(r"^\p{L}+$").is_match(w)
}
pub fn lower(w: &str) -> String {
    w.to_lowercase()
}
pub fn upper(w: &str) -> String {
    w.to_uppercase()
}
pub fn capitalize(w: &str) -> String {
    let mut c = w.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + &c.as_str().to_lowercase(),
        None => String::new(),
    }
}

/// The dictionaries as Misaki grows them: "Paris" found as "paris" and the other way round.
pub fn lexicon(gold: Value, silver: Value, british: bool) -> Lexicon {
    let grow = |d: Value| -> Dict {
        let Value::Object(d) = d else { return Dict::new() };
        let mut e = Dict::with_capacity(d.len() * 3 / 2);
        for (k, v) in &d {
            if js::len(k) < 2 {
                continue;
            }
            if *k == lower(k) {
                let c = capitalize(k);
                if *k != c {
                    e.insert(c, v.clone());
                }
            } else if *k == capitalize(k) {
                e.insert(lower(k), v.clone());
            }
        }
        e.extend(d);
        e
    };
    Lexicon { british, gold: grow(gold), silver: grow(silver) }
}

pub fn apply_stress(ps: Option<String>, stress: Option<f64>) -> Option<String> {
    let (Some(ps), Some(stress)) = (ps.as_ref(), stress) else { return ps };
    let has = |c: char| ps.contains(c);
    let has_vowel = ps.chars().any(vowel);
    let strip = |p: &str| p.replace([PRIMARY, SECONDARY], "");
    if stress < -1.0 {
        return Some(strip(ps));
    }
    if stress == -1.0 || ((stress == 0.0 || stress == -0.5) && has(PRIMARY)) {
        return Some(ps.replace(SECONDARY, "").replace(PRIMARY, &SECONDARY.to_string()));
    }
    if (stress == 0.0 || stress == 0.5 || stress == 1.0) && !has(PRIMARY) && !has(SECONDARY) {
        return Some(if has_vowel { restress(&format!("{SECONDARY}{ps}")) } else { ps.clone() });
    }
    if stress >= 1.0 && !has(PRIMARY) && has(SECONDARY) {
        return Some(ps.replace(SECONDARY, &PRIMARY.to_string()));
    }
    if stress > 1.0 && !has(PRIMARY) && !has(SECONDARY) {
        return Some(if has_vowel { restress(&format!("{PRIMARY}{ps}")) } else { ps.clone() });
    }
    Some(ps.clone())
}
/// A stress mark moved to just before the vowel it belongs to.
fn restress(p: &str) -> String {
    let chars: Vec<char> = p.chars().collect();
    let mut keyed: Vec<(char, f64)> = chars.iter().enumerate().map(|(i, c)| (*c, i as f64)).collect();
    for (i, c) in chars.iter().enumerate() {
        if *c == PRIMARY || *c == SECONDARY {
            if let Some(j) = chars.iter().enumerate().position(|(n, v)| n > i && vowel(*v)) {
                keyed[i].1 = j as f64 - 0.5;
            }
        }
    }
    keyed.sort_by(|a, b| a.1.total_cmp(&b.1));
    keyed.into_iter().map(|x| x.0).collect()
}

#[derive(Clone, Copy)]
pub struct Ctx {
    pub future_vowel: Option<bool>,
    pub future_to: bool,
}
pub type Found = Option<String>;
