// What the rules share: a sentence's context, a rule and its match, the pieces of their patterns, and whether a
// four-digit number is a year.
use super::dates_money::{MONTH_RE, SCALE_RE};
use super::lang::Lang;
use super::units::UNIT_RE;
use crate::base::js;
use std::sync::LazyLock;

pub struct Ctx<'t> {
    pub lang: Lang,
    pub style: Lang,
    pub text: &'t str,
}
impl Ctx<'_> {
    pub fn de(&self) -> bool {
        self.lang.is_de()
    }
}
/// A rule's match in the sentence (byte ranges; `at` is where the rule was tried).
pub struct M<'t> {
    pub text: &'t str,
    pub m: regress::Match,
}
impl<'t> M<'t> {
    /// m[i], undefined when the group took no part.
    pub fn g(&self, i: usize) -> Option<&'t str> {
        self.m.group(i).map(|r| &self.text[r])
    }
    /// m[i] || ""
    pub fn s(&self, i: usize) -> &'t str {
        self.g(i).unwrap_or("")
    }
    /// +m[i], for groups of digits.
    pub fn n(&self, i: usize) -> u64 {
        int(self.s(i))
    }
    pub fn all(&self) -> &'t str {
        &self.text[self.m.range()]
    }
    pub fn at(&self) -> usize {
        self.m.start()
    }
    /// c.text.slice(at + m[0].length)
    pub fn after(&self) -> &'t str {
        &self.text[self.m.end()..]
    }
}
/// Number("123") for digits ("" is 0).
pub fn int(s: &str) -> u64 {
    s.parse().unwrap_or(if s.is_empty() { 0 } else { u64::MAX })
}
pub type Say = Box<dyn Fn(&M, &Ctx) -> Option<String> + Send + Sync>;
pub struct Rule {
    pub re: regress::Regex,
    pub say: Say,
}
/// A rule: its pattern (as JavaScript writes it, the sticky flag left out) and what it says, or None to let the next
/// rule try.
pub fn rule(pattern: &str, flags: &str, say: impl Fn(&M, &Ctx) -> Option<String> + Send + Sync + 'static) -> Rule {
    let re = regress::Regex::with_flags(pattern, flags).unwrap_or_else(|e| panic!("{pattern}: {e}"));
    Rule { re, say: Box::new(say) }
}
/// The 40 letters before `at` (a byte index).
pub fn before<'t>(c: &Ctx<'t>, at: usize) -> &'t str {
    let head = &c.text[..at];
    js::from(head, js::len(head).saturating_sub(40) as isize)
}
pub const NUM: &str = r"\d[\d.,]*\d|\d";
pub const NOT_AFTER: &str = r"(?<![\p{L}\d.,_/])";
pub const SIGN: &str = r"(?:(?<=^|[\s(\[:=~])([+\-−]))?";

/// The German ending of an ordinal by the word before it: "am dritten", "der dritte", "dritter Oktober".
pub fn de_ending(c: &Ctx, at: usize, bare: &'static str) -> &'static str {
    let b = before(c, at);
    let w = rx!(r"(\p{L}+)\s*$", "u").find(b).and_then(|m| m.group(1)).map(|r| b[r].to_lowercase()).unwrap_or_default();
    match w.as_str() {
        "am" | "im" | "vom" | "zum" | "zur" | "beim" | "dem" | "den" | "des" | "bis" | "seit" | "ab" | "jeden"
        | "jedem" | "ihrem" | "seinem" | "deinem" | "meinem" | "einem" | "einen" => "en",
        "der" | "die" | "das" | "jede" | "jeder" | "jedes" | "diese" | "dieser" | "dieses" => "e",
        _ => bare,
    }
}

/// After a four-digit number: a unit, a scale or a currency (then it's an amount, not a year).
static AMOUNT_AFTER: LazyLock<regress::Regex> = LazyLock::new(|| {
    let p = format!(r"^\s?(?:{}|{SCALE_RE}|€|\$|£|EUR|USD|euros?|Euro|dollars?)(?![\p{{L}}])", *UNIT_RE);
    regress::Regex::with_flags(&p, "u").expect("AMOUNT_AFTER")
});
/// Before a four-digit number: what makes it a year (a month, a date, Q1, "in", "seit", a year and a dash…).
static YEAR_BEFORE: LazyLock<regress::Regex> = LazyLock::new(|| {
    let p = r"(?:\bMONTHS\s+(?:\d{1,2}(?:st|nd|rd|th)?,?\s+)?|\b\d{1,2}\.\s?(?:\d{1,2}\.\s?|MONTHS\s+)|\b(?:Q[1-4]|H[12]|FY|CY)\s+|\b(?:in|since|until|till|during|year|years|im|Jahr|Jahre|Jahres|Jahren|seit|Anfang|Ende|Mitte|summer|winter|spring|autumn|fall|Sommer|Winter|Frühjahr|Frühling|Herbst|early|late|mid|circa|anno)\s+|\d{4}\s?[–—-]\s?|\d{4}\/)$";
    regress::Regex::with_flags(&p.replace("MONTHS", MONTH_RE), "iu").expect("YEAR_BEFORE")
});
/// Whether a four-digit number is a year here (see rules.rs). `end`: the byte after it.
pub fn is_year(c: &Ctx, at: usize, end: usize, n: u64) -> bool {
    if !(1000..=2099).contains(&n) {
        return false;
    }
    let (b, after) = (before(c, at), js::cut(&c.text[end..], 30));
    if AMOUNT_AFTER.find(after).is_some() {
        return false;
    }
    if YEAR_BEFORE.find(b).is_some() {
        // ("in 1500 ms" was caught above; "in 1500 files" is said as a year: rare for counts past 1000 in a sentence.)
        return n >= 1100 || rx!(r"\b(?:Q[1-4]|H[12]|FY|year|Jahr)", "i").find(b).is_some();
    }
    let joined = rx!(
        r"\b(?:from|to|of|by|between|and|or|before|after|around|von|bis|ab|vor|nach|zwischen|und|oder|um)\s+$",
        "i"
    );
    if n >= 1900 && joined.find(b).is_some() {
        let ends = rx!(r"^\s*(?:$|[.,;:!?)\]–—-]|[a-zäöü])").find(after).is_some();
        let noun = rx!(
            r"^\s+(?!(?:to|and|or|was|were|is|the|we|i|it|there|when|in|on|at|for|until|till|then|with|as|but)\b)[a-z]"
        );
        if ends && !(c.lang == Lang::En && noun.find(after).is_some()) {
            return true;
        }
    }
    false
}
