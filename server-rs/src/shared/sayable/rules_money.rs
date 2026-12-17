// The rules for phone numbers, versions, money and year ranges.
use super::context::{NUM, Rule, SIGN, before, int, rule};
use super::dates_money::{SCALE_RE, currency_of};
use super::numbers::{cardinal, de99, digit_by_digit, en99, year};
use super::said::money;

const PHONE_WORDS: &str = r"\b(?:call|phone|tel|telephone|fax|mobile|cell|number|ruf|rufe|anrufen|telefon|telefonnummer|nummer|handy|mobil|unter|whatsapp)\b\.?:?\s*(?:\p{L}+\s+){0,2}$";
/// A part of a version: "05" said digit by digit.
fn part(p: &str, c: &super::context::Ctx) -> String {
    if p.len() > 1 && p.starts_with('0') { digit_by_digit(p, c.lang) } else { cardinal(p, c.lang, None) }
}

pub fn money_rules() -> Vec<Rule> {
    vec![
        // Phone numbers: "+49 30 1234567", "030 1234567", "(030) 123-4567", or digits after "call", "Telefon", "unter".
        rule(
            r"(?<![\p{L}\d.,])(\+\d{1,3}|\(?0\d{1,5}\)?|\d{2,6})(?:[ \/-]\(?\d{2,}\)?){0,5}(?![\d.,]\d|\p{L})",
            "u",
            |m, c| {
                let all = m.all();
                let digits = all.bytes().filter(u8::is_ascii_digit).count();
                let lead = all.starts_with(['+', '(', '0']) && all != "0";
                if digits < 6 || !(lead || rx!(PHONE_WORDS, "iu").find(before(c, m.at())).is_some()) {
                    return None;
                }
                let groups: Vec<String> = all
                    .split([' ', '/', '-'])
                    .filter(|g| !g.is_empty())
                    .map(|g| format!("{}{}", if g.starts_with('+') { "plus " } else { "" }, digit_by_digit(g, c.lang)))
                    .collect();
                Some(groups.join(", "))
            },
        ),
        // Versions: "0.2.29", "v1.2", "Version 2.10", an address "192.168.0.1".
        rule(r"(?<![\p{L}\d.,])(v|V)?(\d+(?:\.\d+){2,})(?![\d]|\.\d)", "u", |m, c| {
            let parts: Vec<&str> = m.s(2).split('.').collect();
            let v = m.g(1).is_some();
            if !v && parts[1..].iter().all(|p| p.len() == 3) && parts[0].len() <= 3 {
                return None;
            }
            let ip = parts.len() == 4
                && parts.iter().all(|p| p.parse::<f64>().unwrap_or(f64::MAX) <= 255.0)
                && !v
                && rx!(r"version\s*$", "i").find(before(c, m.at())).is_none();
            let dot = match (ip, c.de()) {
                (_, true) => " Punkt ",
                (true, false) => " dot ",
                (false, false) => " point ",
            };
            let said: Vec<String> = parts.iter().map(|p| part(p, c)).collect();
            Some(format!("{}{}", if v { "version " } else { "" }, said.join(dot)))
        }),
        rule(
            r"(?<![\p{L}\d.,])(?:(v|V)(\d+)\.(\d+)|(?<=\b(?:[Vv]ersion|[Rr]elease)\s)(\d+)\.(\d+))(?![\d]|\.\d)",
            "u",
            |m, c| {
                let (a, b) = (m.g(2).or(m.g(4)).unwrap_or(""), m.g(3).or(m.g(5)).unwrap_or(""));
                let dot = if c.de() { " Punkt " } else { " point " };
                let v = if m.g(1).is_some() { "version " } else { "" };
                Some(format!("{v}{}{dot}{}", cardinal(a, c.lang, None), part(b, c)))
            },
        ),
        // Money, the currency first: "€12", "-$5.50", "$1,234.56", "€1.2M", "EUR 12,50".
        rule(
            &format!(
                r"(?<![\p{{L}}\d])([+\-−])?(€|\$|£|EUR|USD|GBP|CHF)\s?([+\-−])?({NUM})(?:\s?({SCALE_RE})(?![\p{{L}}]))?"
            ),
            "u",
            |m, c| money(m.g(1).or(m.g(3)), m.s(4), m.g(5), currency_of(m.s(2))?, c),
        ),
        // Money, the currency after: "1.964,55 €", "37,97 euros", "-24,99 €", "3 Mio. €", "4,99 EUR".
        rule(
            &format!(
                r"(?<![\p{{L}}\d.,]){SIGN}({NUM})(?:,[-–]{{1,2}})?(?:\s?({SCALE_RE}))?\s?(€|\$|£|EUR|USD|GBP|CHF|[Ee]uros?|[Dd]ollars?|[Pp]ounds?|Pfund|Franken)(?![\p{{L}}])"
            ),
            "u",
            |m, c| money(m.g(1), m.s(2), m.g(3), currency_of(m.s(4))?, c),
        ),
        // Year ranges: "2024/25", "2024–2025", "2024-25".
        rule(r"(?<![\d.,\/])(\d{4})\s?([\/–—-])\s?(\d{4}|\d{2})(?![\d\/])", "", |m, c| {
            let short = m.s(3).len() == 2;
            let a = m.n(1);
            let b = if short { a / 100 * 100 + m.n(3) } else { m.n(3) };
            if !(1000..=2099).contains(&a) || b <= a || b - a > 200 {
                return None;
            }
            // ("2024/25" is a season or a school year: "vierundzwanzig fünfundzwanzig", "twenty twenty-four to
            // twenty-five".)
            let to = match (c.de(), m.s(2)) {
                (true, "/") => " ",
                (true, _) => " bis ",
                _ => " to ",
            };
            let end = match (short, c.de()) {
                (true, true) => de99(int(m.s(3))),
                (true, false) => en99(int(m.s(3))),
                _ => year(b, c.lang),
            };
            Some(format!("{}{to}{end}", year(a, c.lang)))
        }),
    ]
}
