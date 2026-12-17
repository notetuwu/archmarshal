// How dates, times, money and numbers with units are said, for the rules.
use super::context::{Ctx, de_ending};
use super::dates_money::{MONTHS_DE, MONTHS_EN, currency, scaled};
use super::lang::Lang;
use super::numbers::{EN1, G, de_int, digit_by_digit, en_int, en99, ordinal, year};
use super::parse::{Num, is_one, num_words, parse_num, sign};
use super::units::unit;

/// A date's words. `y`: the year's digits, or "". `lang`: the language it's said in (an English month name is said
/// the English way in a German sentence).
pub fn date_words(c: &Ctx, lang: Lang, at: usize, d: u64, m: u64, y: &str, month: Option<&str>) -> Option<String> {
    if !(1..=31).contains(&d) || !(1..=12).contains(&m) {
        return None;
    }
    let yy = if y.is_empty() {
        0
    } else if y.len() == 2 {
        2000 + super::context::int(y)
    } else {
        super::context::int(y)
    };
    if lang.is_de() {
        let month = month.unwrap_or(MONTHS_DE[m as usize - 1]);
        let y = if y.is_empty() { String::new() } else { format!(" {}", year(yy, Lang::De)) };
        return Some(format!("{} {month}{y}", ordinal(d, Lang::De, de_ending(c, at, "er"))));
    }
    let month = month.unwrap_or(MONTHS_EN[m as usize - 1]);
    let y = if y.is_empty() { String::new() } else { format!(", {}", year(yy, Lang::En)) };
    Some(format!("{month} {}{y}", ordinal(d, Lang::En, "e")))
}
/// A number as said, with its unit if one follows.
pub fn number_said(x: &Num, lang: Lang, u: &str) -> String {
    let Some((w, g)) = unit(u) else {
        return num_words(x, lang, None);
    };
    let one = is_one(x);
    if lang.is_de() {
        let g = if one { Some(g.unwrap_or(G::M)) } else { None };
        return format!("{} {}", num_words(x, Lang::De, g), if one { w[2] } else { w[3] });
    }
    format!("{} {}", num_words(x, Lang::En, None), if one { w[0] } else { w[1] })
}
/// A number alone, as plain words (for "3x", "1920x1080").
pub fn plain_num(raw: &str, c: &Ctx) -> String {
    match parse_num(raw, c.style, false) {
        Some(x) => num_words(&x, c.lang, None),
        None => digit_by_digit(raw, c.lang),
    }
}
pub fn time_words(h: u64, mi: u64, sec: Option<u64>, ap: &str, lang: Lang) -> String {
    let secs = match sec {
        Some(s) if s > 0 && lang.is_de() => {
            format!(" und {} {}", de_int(s), if s == 1 { "Sekunde" } else { "Sekunden" })
        }
        Some(s) if s > 0 => format!(" and {} {}", en_int(s), if s == 1 { "second" } else { "seconds" }),
        _ => String::new(),
    };
    let ap = ap.to_lowercase();
    if lang.is_de() {
        let hh = if ap == "p" && h < 12 { h + 12 } else { h };
        let hours = if hh == 1 { "ein".into() } else { de_int(hh) };
        let mins = if mi > 0 { format!(" {}", de_int(mi)) } else { String::new() };
        return format!("{hours} Uhr{mins}{secs}");
    }
    let mut suffix = if ap.is_empty() { String::new() } else { format!(" {ap}.m.") };
    let mut hh = h;
    if ap.is_empty() && h > 12 && h < 24 {
        hh = h - 12;
        suffix = " p.m.".into();
    }
    if ap.is_empty() && (h == 0 || h == 24) {
        if mi == 0 && secs.is_empty() {
            return "midnight".into();
        }
        hh = 12;
        suffix = " a.m.".into();
    }
    let m = match mi {
        0 if suffix.is_empty() => " o'clock".into(),
        0 => String::new(),
        1..10 => format!(" oh {}", EN1[mi as usize]),
        _ => format!(" {}", en99(mi)),
    };
    format!("{}{m}{suffix}{secs}", en_int(hh))
}
pub fn money(sg: Option<&str>, raw: &str, scale: Option<&str>, cur: &str, c: &Ctx) -> Option<String> {
    let x = parse_num(raw, c.style, true)?;
    let (s, w) = (sign(sg, c.lang), currency(cur, c.lang));
    if scale.is_some() {
        return Some(format!("{s}{} {}", scaled(&x, scale, c.lang), w[1]));
    }
    if x.frac.len() > 2 {
        return Some(format!("{s}{} {}", num_words(&x, c.lang, None), w[1]));
    }
    // (+x.frac.padEnd(2, "0"))
    let cents = if x.frac.is_empty() { 0 } else { super::context::int(&format!("{:0<2}", x.frac)) };
    let digits = x.int.trim_start_matches('0');
    let (whole_one, whole_none) = (digits == "1", digits.is_empty());
    let units = format!(
        "{} {}",
        num_words(&Num::whole(&x.int), c.lang, Some(G::M)),
        if whole_one { w[0] } else { w[1] }
    );
    let count = match (c.de(), cents) {
        (true, 1) => "ein".into(),
        (true, _) => de_int(cents),
        _ => en_int(cents),
    };
    let cent_words = format!("{count} {}", if cents == 1 { w[2] } else { w[3] });
    if cents == 0 {
        return Some(format!("{s}{units}"));
    }
    if whole_none {
        return Some(format!("{s}{cent_words}"));
    }
    Some(format!("{s}{units} {} {cent_words}", if c.de() { "und" } else { "and" }))
}
