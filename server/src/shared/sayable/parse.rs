// Reading a written number ("1.964,55", "3.150", "8.8") by the sentence's style, and saying it.
use super::lang::Lang;
use super::numbers::{G, cardinal, digit_by_digit};

/// A number's whole part and decimals ("" for none); `grouped`: written with thousands marks (so a long one is still
/// a count).
#[derive(Clone, Debug, Default)]
pub struct Num {
    pub int: String,
    pub frac: String,
    pub grouped: bool,
}
impl Num {
    pub fn whole(int: &str) -> Num {
        Num { int: int.into(), ..Num::default() }
    }
    fn with(int: &str, frac: &str) -> Num {
        Num { int: int.into(), frac: frac.into(), grouped: false }
    }
}
fn count(s: &str, c: char) -> usize {
    s.matches(c).count()
}
/// Which way the sentence writes its numbers: German ("1.964,55", "4,99"), English ("1,234.56", "8.8"), or neither.
pub fn number_style(text: &str, lang: Lang) -> Lang {
    let (mut de, mut en) = (0, 0);
    for m in rx!(r"(?<![\d.,])\d[\d.,]*\d(?![\d])").find_iter(text) {
        let t = &text[m.range()];
        let (dots, commas) = (count(t, '.'), count(t, ','));
        if dots > 0 && commas > 0 {
            if t.rfind(',') > t.rfind('.') {
                de += 1;
            } else {
                en += 1;
            }
            continue;
        }
        let groups: Vec<&str> = t.split(['.', ',']).collect();
        let thousands = groups.len() > 2 && groups[1..].iter().all(|g| g.len() == 3) && groups[0].len() <= 3;
        if commas == 1 && groups[1].len() != 3 {
            de += 1;
        } else if commas > 1 && thousands {
            en += 1;
        } else if dots > 1 && thousands {
            de += 1;
        } else if dots == 1 && groups[1].len() != 3 && groups[1].len() <= 2 {
            en += 1;
        }
    }
    if de > en {
        Lang::De
    } else if en > de {
        Lang::En
    } else {
        lang
    }
}
fn all_digits(s: &str) -> bool {
    !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit())
}
/// In groups of three after the first of one to three.
fn grouped(s: &str, sep: char) -> bool {
    let g: Vec<&str> = s.split(sep).collect();
    (1..=3).contains(&g[0].len()) && g[1..].iter().all(|x| x.len() == 3)
}
/// A written number ("1.964,55", "3.150", "1,000,000", "8.8") as its whole part and decimals, or None when its marks
/// make no number ("1.2.3", a version). `money`: a three-digit group after a single mark is thousands.
pub fn parse_num(raw: &str, style: Lang, money: bool) -> Option<Num> {
    if all_digits(raw) {
        return Some(Num::whole(raw));
    }
    let (dots, commas) = (count(raw, '.'), count(raw, ','));
    if dots > 0 && commas > 0 {
        let (dec, th) = if raw.rfind(',') > raw.rfind('.') { (',', '.') } else { ('.', ',') };
        let at = raw.rfind(dec)?;
        let (head, frac) = (&raw[..at], &raw[at + 1..]);
        if head.contains(dec) || !grouped(head, th) {
            return None;
        }
        return Some(Num::with(&head.replace(th, ""), frac));
    }
    let sep = if dots > 0 { '.' } else { ',' };
    if dots.max(commas) > 1 {
        return grouped(raw, sep).then(|| Num::whole(&raw.replace(sep, "")));
    }
    let mut it = raw.split(sep);
    let (a, b) = (it.next().unwrap_or(""), it.next().unwrap_or(""));
    if b.len() != 3 || a.starts_with('0') || a.len() > 3 {
        return Some(Num::with(a, b));
    }
    let thousands = money || if sep == '.' { style.is_de() } else { style == Lang::En };
    Some(if thousands { Num::whole(&format!("{a}{b}")) } else { Num::with(a, b) })
}
/// A number's words: a whole number, or "eight point eight" / "acht Komma acht".
pub fn num_words(x: &Num, lang: Lang, g: Option<G>) -> String {
    let frac = !x.frac.is_empty();
    let whole = if x.int.len() > 1 && x.int.starts_with('0') && !frac {
        digit_by_digit(&x.int, lang)
    } else if x.int.len() >= 7 && !frac && !x.grouped {
        digit_by_digit(&x.int, lang)
    } else {
        cardinal(&x.int, lang, if frac { None } else { g })
    };
    if !frac {
        return whole;
    }
    let point = if lang.is_de() { "Komma" } else { "point" };
    format!("{whole} {point} {}", digit_by_digit(&x.frac, lang))
}
pub fn is_one(x: &Num) -> bool {
    x.frac.is_empty() && !x.int.is_empty() && x.int.trim_start_matches('0') == "1"
}
pub fn sign(s: Option<&str>, _lang: Lang) -> &'static str {
    match s {
        None | Some("") => "",
        Some("+") => "plus ",
        _ => "minus ",
    }
}
