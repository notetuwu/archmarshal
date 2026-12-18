// The rules for "3x" and "1920x1080", numbers with a scale or a unit, signs and "per" (the last ones tried).
use super::context::{NOT_AFTER, NUM, Rule, SIGN, is_year, rule};
use super::dates_money::{SCALE_RE, scaled};
use super::numbers::{G, year};
use super::parse::{is_one, num_words, parse_num, sign};
use super::said::{number_said, plain_num};
use super::units::{PER, UNIT_RE};

pub fn amount_rules() -> Vec<Rule> {
    let per = PER.iter().map(|(k, _)| *k).collect::<Vec<_>>().join("|");
    vec![
        // Times as "3x", sizes as "1920x1080", "3×4".
        rule(r"(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)\s?[x×]\s?(\d+(?:[.,]\d+)?)(?![\p{L}\d])", "u", |m, c| {
            let (a, b) = (plain_num(m.s(1), c), plain_num(m.s(2), c));
            let by = if c.de() {
                "mal"
            } else if m.all().contains('×') {
                "times"
            } else {
                "by"
            };
            Some(format!("{a} {by} {b}"))
        }),
        rule(r"(?<![\p{L}\d.,])(\d+(?:[.,]\d+)?)\s?x(?![\p{L}\d])", "u", |m, c| {
            Some(format!("{} {}", plain_num(m.s(1), c), if c.de() { "mal" } else { "times" }))
        }),
        // A number, signed or not, with a scale or a unit after it: "-3 °C", "128k", "12 GB", "46%", "8.8 s", "+5".
        rule(
            &format!(
                r"{NOT_AFTER}{SIGN}({NUM})(?:\s?({SCALE_RE})(?![\p{{L}}])|\s?({})(?![\p{{L}}\d]|\/\d))?",
                *UNIT_RE
            ),
            "u",
            |m, c| {
                let (raw, s) = (m.s(2), sign(m.g(1), c.lang));
                let digits = raw.bytes().all(|b| b.is_ascii_digit());
                if let Some(sc) = m.g(3) {
                    if !(sc == "K" || sc == "M") || digits {
                        let x = parse_num(raw, c.style, false)?;
                        if sc == "K" {
                            return Some(format!("{s}{} K", num_words(&x, c.lang, None)));
                        }
                        return Some(format!("{s}{}", scaled(&x, Some(sc), c.lang)));
                    }
                }
                let unit = m.g(4);
                if raw.len() == 4 && digits && s.is_empty() && unit.is_none() {
                    let n = super::context::int(raw);
                    if is_year(c, m.at(), m.m.end(), n) {
                        return Some(year(n, c.lang));
                    }
                }
                let mut x = parse_num(raw, c.style, false)?;
                x.grouped = raw.contains(['.', ',']) && x.frac.is_empty();
                // (German "ein" before a noun, "eine" before one that looks feminine: -e, -ung, -heit, -keit, -ion,
                // -tät.)
                let noun = if c.de() && is_one(&x) && unit.is_none() {
                    let after = m.after();
                    rx!(r"^\s+([A-ZÄÖÜ]\p{L}+)", "u").find(after).and_then(|f| f.group(1)).map(|r| &after[r])
                } else {
                    None
                };
                let g = noun.map(|n| {
                    let f = ["e", "ung", "heit", "keit", "ion", "tät"].iter().any(|e| n.ends_with(e));
                    if f { G::F } else { G::M }
                });
                if let Some(u) = unit {
                    return Some(format!("{s}{}", number_said(&x, c.lang, u)));
                }
                Some(format!("{s}{}", num_words(&x, c.lang, g)))
            },
        ),
        // Signs between numbers, and "about": "3 + 4", "2 * 3", "a = b", "< 5", "±2", "~5", "≈ 10", "&".
        rule(r"(?<=[\d\s])\s?([+*÷=<>≤≥≠^])\s?(?=[\d\s])", "", |m, c| {
            let w = match m.s(1) {
                "+" => ["plus", "plus"],
                "*" => ["times", "mal"],
                "÷" => ["divided by", "geteilt durch"],
                "=" => ["equals", "gleich"],
                "<" => ["less than", "kleiner als"],
                ">" => ["greater than", "größer als"],
                "≤" => ["at most", "höchstens"],
                "≥" => ["at least", "mindestens"],
                "≠" => ["is not", "ungleich"],
                _ => ["to the power of", "hoch"],
            };
            Some(format!(" {} ", w[usize::from(c.de())]))
        }),
        rule(r"([±~≈])\s?(?=[+\-−]?\d)", "", |m, c| {
            let w = match m.s(1) {
                "±" => ["plus or minus ", "plus minus "],
                "~" => ["about ", "etwa "],
                _ => ["about ", "ungefähr "],
            };
            Some(w[usize::from(c.de())].into())
        }),
        rule(r"\s?&\s?", "", |_m, c| Some(if c.de() { " und " } else { " and " }.into())),
        // "per": "tokens/s", "€/Monat", "km/h" after a unit.
        rule(&format!(r"(?<=[\p{{L}}€$£%°])\/({per})(?![\p{{L}}\d])"), "u", |m, c| {
            let w = PER.iter().find(|(k, _)| *k == m.s(1))?.1;
            Some(if c.de() { format!(" pro {}", w[1]) } else { format!(" per {}", w[0]) })
        }),
    ]
}
