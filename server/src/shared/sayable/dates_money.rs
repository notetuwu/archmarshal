// Words for months, currencies and scales ("Mio.", "k") said after numbers.
use super::lang::Lang;
use super::parse::{Num, is_one, num_words};

pub const MONTHS_EN: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
pub const MONTHS_DE: [&str; 12] = [
    "Januar",
    "Februar",
    "März",
    "April",
    "Mai",
    "Juni",
    "Juli",
    "August",
    "September",
    "Oktober",
    "November",
    "Dezember",
];
const MONTH_SHORT: [(&str, u64); 17] = [
    ("jan", 1),
    ("feb", 2),
    ("mar", 3),
    ("mär", 3),
    ("apr", 4),
    ("may", 5),
    ("mai", 5),
    ("jun", 6),
    ("jul", 7),
    ("aug", 8),
    ("sep", 9),
    ("sept", 9),
    ("oct", 10),
    ("okt", 10),
    ("nov", 11),
    ("dec", 12),
    ("dez", 12),
];
/// The month a word names (1–12), or 0.
pub fn month_of(w: &str) -> u64 {
    let l = w.to_lowercase();
    let l = l.strip_suffix('.').unwrap_or(&l);
    let find = |ms: &[&str; 12]| ms.iter().position(|m| m.to_lowercase() == l);
    match (find(&MONTHS_EN), find(&MONTHS_DE)) {
        (Some(i), _) | (None, Some(i)) => i as u64 + 1,
        _ => MONTH_SHORT.iter().find(|(k, _)| *k == l).map_or(0, |(_, n)| *n),
    }
}
/// The month in words for a month's written name: the name itself when longer than three letters, else the full one.
pub fn month_word(written: &str, mo: u64, lang: Lang) -> String {
    let w = written.strip_suffix('.').unwrap_or(written);
    if crate::base::js::len(w) > 3 {
        return w.into();
    }
    (if lang.is_de() { MONTHS_DE } else { MONTHS_EN })[mo as usize - 1].into()
}
pub const MONTH_RE: &str = r"(?:January|February|March|April|May|June|July|August|September|October|November|December|Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|(?:Jan|Feb|Mar|Mär|Apr|Jun|Jul|Aug|Sept?|Oct|Okt|Nov|Dec|Dez)\.?)";

/// Currencies: [singular, plural, cent, cents] in English and German.
pub fn currency(cur: &str, lang: Lang) -> [&'static str; 4] {
    match (cur, lang) {
        ("eur", Lang::En) => ["euro", "euros", "cent", "cents"],
        ("eur", Lang::De) => ["Euro", "Euro", "Cent", "Cent"],
        ("usd", Lang::En) => ["dollar", "dollars", "cent", "cents"],
        ("usd", Lang::De) => ["Dollar", "Dollar", "Cent", "Cent"],
        ("gbp", Lang::En) => ["pound", "pounds", "penny", "pence"],
        ("gbp", Lang::De) => ["Pfund", "Pfund", "Penny", "Pence"],
        (_, Lang::En) => ["Swiss franc", "Swiss francs", "centime", "centimes"],
        (_, Lang::De) => ["Franken", "Franken", "Rappen", "Rappen"],
    }
}
pub fn currency_of(w: &str) -> Option<&'static str> {
    let l = w.to_lowercase();
    let l = l.as_str();
    if w == "€" || matches!(l, "eur" | "euro" | "euros") {
        Some("eur")
    } else if w == "$" || matches!(l, "usd" | "dollar" | "dollars") {
        Some("usd")
    } else if w == "£" || matches!(l, "gbp" | "pound" | "pounds" | "pfund") {
        Some("gbp")
    } else if matches!(l, "chf" | "franken") {
        Some("chf")
    } else {
        None
    }
}
/// Scales after a number: "1.2M", "3 Mio.", "5k": [English, German one, German many].
fn scale(s: &str) -> Option<[&'static str; 3]> {
    Some(match s {
        "k" | "K" => ["thousand", "tausend", "tausend"],
        "M" | "Mio" | "million" | "Million" | "Millionen" => ["million", "Million", "Millionen"],
        "bn" | "Mrd" | "billion" | "Milliarden" => ["billion", "Milliarde", "Milliarden"],
        _ => return None,
    })
}
pub const SCALE_RE: &str = r"(?:k|K|M|Mio\.?|Mrd\.?|bn|million|Million|Millionen|billion|Milliarden)";
pub fn scaled(x: &Num, sc: Option<&str>, lang: Lang) -> String {
    let Some(s) = sc.and_then(|s| scale(s.strip_suffix('.').unwrap_or(s))) else {
        return num_words(x, lang, None);
    };
    if lang == Lang::En {
        return format!("{} {}", num_words(x, lang, None), s[0]);
    }
    if s[1] == "tausend" {
        return format!("{} tausend", num_words(x, lang, None));
    }
    if is_one(x) { format!("eine {}", s[1]) } else { format!("{} {}", num_words(x, lang, None), s[2]) }
}
