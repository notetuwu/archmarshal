// The rules for decades, ranges, scientific numbers, ordinals, "#121", "Q3" and fractions.
use super::context::{Rule, before, de_ending, rule};
use super::lang::Lang;
use super::numbers::{cardinal, de99, digit_by_digit, en99, ordinal, year};
use super::parse::{Num, num_words};
use super::text_words::{fraction, slash_fraction};

pub fn number_rules() -> Vec<Rule> {
    vec![
        // Decades: "1990s", "the 90s", "1990er".
        rule(r"(?<![\d.,])(\d{2})?(\d)0(s|er)(?![\p{L}])", "u", |m, _c| {
            let tens = m.n(2) * 10;
            let century = m.g(1).map(|_| m.n(1) * 100);
            if m.s(3) == "s" {
                if let (Some(h), 0) = (century, tens) {
                    return Some(format!("{}s", year(h, Lang::En)));
                }
                let w = century.map_or_else(|| en99(tens), |h| year(h + tens, Lang::En));
                return Some(w.strip_suffix('y').map_or(w.clone(), |s| format!("{s}ies")));
            }
            Some(format!("{}er", century.map_or_else(|| de99(tens), |h| year(h + tens, Lang::De))))
        }),
        // Number ranges: "3–5", "9–17 Uhr", "3-5" (the second number is said by the rules after this one).
        rule(r"(?<=(?<![\d.,]\d*[.,])\b\d+)\s?(?:–|—|(?<=\d)-(?=\d)|\s-\s)\s?(?=[+\-−]?\d)", "", |_m, c| {
            Some(if c.de() { " bis " } else { " to " }.into())
        }),
        // Scientific: "1e6", "1.5e-3", "6.02E23".
        rule(r"(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)[eE]([+\-−]?\d+)(?![\p{L}\d])", "u", |m, c| {
            let mut it = m.s(1).split(['.', ',']);
            let x = Num { int: it.next().unwrap_or("").into(), frac: it.next().unwrap_or("").into(), grouped: false };
            let e = m.s(2);
            let e = e.strip_prefix('+').unwrap_or(e).replacen('−', "-", 1);
            let exp = match e.strip_prefix('-') {
                Some(rest) => format!("minus {}", cardinal(rest, c.lang, None)),
                None => cardinal(&e, c.lang, None),
            };
            Some(if c.de() {
                format!("{} mal zehn hoch {exp}", num_words(&x, Lang::De, None))
            } else {
                format!("{} times ten to the power of {exp}", num_words(&x, Lang::En, None))
            })
        }),
        // English ordinals: "2nd", "21st", "the 3rd".
        rule(r"(?<![\p{L}\d.,])(\d+)(st|nd|rd|th)(?![\p{L}])", "u", |m, c| Some(ordinal(m.n(1), c.lang, "e"))),
        // German ordinals: "das 2. Angebot", "am 3. des Monats", "zum 5. Mal".
        rule(
            r"(?<![\p{L}\d.,])(\d{1,3})\.(?=\s+(?:[A-ZÄÖÜ]\p{L}|des\b|der\b|(?:bis|und|oder)\s+\d{1,2}\.\s))",
            "u",
            |m, c| {
                let end = de_ending(c, m.at(), "");
                let article = rx!(
                    r"\b(?:der|die|das|ein|eine|einer|einem|einen|zum|am|im|beim|vom|zur|jede[nmrs]?)\s+$",
                    "i"
                );
                if end.is_empty() && article.find(before(c, m.at())).is_none() {
                    return None;
                }
                Some(ordinal(m.n(1), Lang::De, if end.is_empty() { "e" } else { end }))
            },
        ),
        // Numbers: "#121", "Q3", "H1".
        rule(r"#(\d+)(?![\p{L}\d])", "u", |m, c| {
            let d = m.s(1);
            let n = if d.len() > 6 { digit_by_digit(d, c.lang) } else { cardinal(d, c.lang, None) };
            Some(format!("{} {n}", if c.de() { "Nummer" } else { "number" }))
        }),
        rule(r"(?<![\p{L}\d])([QH])([1-4])(?![\p{L}\d])", "u", |m, c| {
            if m.s(1) == "H" && m.n(2) > 2 {
                return None;
            }
            Some(format!("{} {}", m.s(1), cardinal(m.s(2), c.lang, None)))
        }),
        // Fractions: "½", "1½", "1/2", "3/5" (of), "24/7".
        rule(r"(?<![\p{L}\d.,])(\d+)?\s?([½¼¾⅓⅔⅛⅕⅒])", "u", |m, c| {
            let (f, de) = (fraction(m.s(2)), c.de());
            let Some(n) = m.g(1) else {
                if m.s(2) == "½" && rx!(r"^\s+(?:of|so)\b").find(m.after()).is_some() {
                    return Some(if de { "halb" } else { "half" }.into());
                }
                return Some(if de { f[2] } else { f[0] }.into());
            };
            if de {
                let one = super::context::int(n) == 1;
                return Some(format!("{}{}", if one { "ein".into() } else { cardinal(n, Lang::De, None) }, f[3]));
            }
            Some(format!("{} {}", cardinal(n, Lang::En, None), f[1]))
        }),
        rule(r"(?<![\p{L}\d.,\/])(\d{1,3})\/(\d{1,3})(?![\d\/]|[.,]\d)", "u", |m, c| {
            let (k, de) = (format!("{}/{}", m.s(1), m.s(2)), c.de());
            if k == "24/7" {
                return Some(if de { "vierundzwanzig sieben" } else { "twenty-four seven" }.into());
            }
            if let Some(w) = slash_fraction(&k) {
                return Some(w[usize::from(de)].into());
            }
            if m.n(1) > m.n(2) {
                return None;
            }
            let of = if de { "von" } else { "of" };
            Some(format!("{} {of} {}", cardinal(m.s(1), c.lang, None), cardinal(m.s(2), c.lang, None)))
        }),
    ]
}
