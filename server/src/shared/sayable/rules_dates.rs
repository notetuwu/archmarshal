// The rules for dates, times and ratios.
use super::context::{Rule, before, int, rule};
use super::dates_money::{MONTH_RE, month_of, month_word};
use super::lang::Lang;
use super::numbers::{cardinal, ordinal, year};
use super::said::{date_words, time_words};

pub fn date_rules() -> Vec<Rule> {
    vec![
        // ISO dates and times: "2026-12-13", "2026-12-13T09:30".
        rule(r"(?<![\d.\/-])(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?(?![\d])", "", |m, c| {
            let d = date_words(c, c.lang, m.at(), m.n(3), m.n(2), m.s(1), None)?;
            if m.g(4).is_none() {
                return Some(d);
            }
            Some(format!("{d}, {}", time_words(m.n(4), m.n(5), None, "", c.lang)))
        }),
        // German dates: "13.12.2026", "3.10.", "13.12.26".
        rule(r"(?<![\d.,])(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2}(?!\d))?(?![\d])", "", |m, c| {
            let y = m.s(3);
            if y.len() == 2 && !c.de() {
                return None;
            }
            // (Without a year, "15.12.", only in German and not after a version or a chapter: "TypeScript 5.4.",
            // "Kapitel 3.1.")
            if y.is_empty()
                && (!c.de()
                    || rx!(r"^(?:\s|$|[,;:!?)])").find(m.after()).is_none()
                    || rx!(
                        r"(?:\b(?:[Vv]ersion|v|Kapitel|Abschnitt|section|chapter)|\p{Lu}\p{L}*[a-z]\p{Lu}\p{L}*)\s*$",
                        "u"
                    )
                    .find(before(c, m.at()))
                    .is_some())
            {
                return None;
            }
            date_words(c, c.lang, m.at(), m.n(1), m.n(2), y, None)
        }),
        // Slashed dates: "12/13/2026" (month first in English, unless it can't be), "13/12/2026".
        rule(r"(?<![\d\/.])(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})(?![\d\/])", "", |m, c| {
            let (a, b) = (m.n(1), m.n(2));
            let md = a <= 12 && (b > 12 || c.lang == Lang::En);
            let (d, mo) = if md { (b, a) } else { (a, b) };
            date_words(c, c.lang, m.at(), d, mo, m.s(3), None)
        }),
        // "October 29, 2025", "Oct. 29th".
        rule(
            &format!(
                r"(?<![\p{{L}}])({MONTH_RE})\s+(\d{{1,2}})(?:st|nd|rd|th)?(?:,?\s+(\d{{4}}))?(?![\d:.,]\d|\p{{L}})"
            ),
            "u",
            |m, c| {
                let mo = month_of(m.s(1));
                if mo == 0 {
                    return None;
                }
                let word = month_word(m.s(1), mo, c.lang);
                date_words(c, Lang::En, m.at(), m.n(2), mo, m.s(3), Some(&word))
            },
        ),
        // "20 November", "20th November 2025", "3. Oktober", "am 3. Oktober 2025".
        rule(
            &format!(r"(?<![\d.,])(\d{{1,2}})(\.|st|nd|rd|th)?\s(?:of\s)?({MONTH_RE})(?:,?\s(\d{{4}}))?(?![\p{{L}}])"),
            "u",
            |m, c| {
                let (d, mo) = (m.n(1), month_of(m.s(3)));
                if mo == 0 || !(1..=31).contains(&d) {
                    return None;
                }
                let word = month_word(m.s(3), mo, c.lang);
                if c.de() {
                    return date_words(c, c.lang, m.at(), d, mo, m.s(4), Some(&word));
                }
                let the = if rx!(r"\bthe\s+$", "i").find(before(c, m.at())).is_some() { "" } else { "the " };
                let y = m.g(4).map_or(String::new(), |y| format!(", {}", year(int(y), Lang::En)));
                Some(format!("{the}{} of {word}{y}", ordinal(d, Lang::En, "e")))
            },
        ),
        // Times: "9:30", "17:00 Uhr", "5:30pm", "9.30 Uhr", "5pm", "11 a.m.".
        rule(
            r"(?<![\d.,:])(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s?([ap])\.?\s?m\.?(?![\p{L}]))?(\s?Uhr\b)?(?![\d:])",
            "iu",
            |m, c| {
                let (h, mi) = (m.n(1), m.n(2));
                if h > 24 || mi > 59 {
                    return None;
                }
                Some(time_words(h, mi, m.g(3).map(int), m.s(4), c.lang))
            },
        ),
        // A ratio or a score: "3:1", "2:0".
        rule(r"(?<![\d.,:])(\d{1,3}):(\d{1,3})(?![\d:])", "", |m, c| {
            if m.s(2).len() == 2 && m.n(1) <= 24 {
                return None;
            }
            let to = if c.de() { "zu" } else { "to" };
            Some(format!("{} {to} {}", cardinal(m.s(1), c.lang, None), cardinal(m.s(2), c.lang, None)))
        }),
        rule(r"(?<![\d.,:])(\d{1,2})\.(\d{2})\s?Uhr\b", "u", |m, c| {
            let (h, mi) = (m.n(1), m.n(2));
            if h > 24 || mi > 59 {
                return None;
            }
            Some(time_words(h, mi, None, "", c.lang))
        }),
        rule(r"(?<![\d.,:])(\d{1,2})\s?([ap])\.?\s?m\b\.?", "iu", |m, c| {
            let h = m.n(1);
            if !(1..=12).contains(&h) {
                return None;
            }
            Some(time_words(h, 0, None, m.s(2), c.lang))
        }),
    ]
}
