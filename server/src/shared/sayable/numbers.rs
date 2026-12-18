// Whole numbers, ordinals and years as words, in English and German.
use super::lang::Lang;

#[rustfmt::skip]
pub const EN1: [&str; 20] = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
    "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const EN10: [&str; 10] = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
pub fn en99(n: u64) -> String {
    if n < 20 {
        return EN1[n as usize].into();
    }
    let tens = EN10[(n / 10) as usize];
    if n % 10 > 0 { format!("{tens}-{}", EN1[(n % 10) as usize]) } else { tens.into() }
}
fn en999(n: u64) -> String {
    let h = if n / 100 > 0 { format!("{} hundred", EN1[(n / 100) as usize]) } else { String::new() };
    let r = if n % 100 > 0 { en99(n % 100) } else { String::new() };
    [h, r].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ")
}
const EN_BIG: [&str; 5] = ["", " thousand", " million", " billion", " trillion"];
pub fn en_int(mut n: u64) -> String {
    if n == 0 {
        return "zero".into();
    }
    let mut parts = vec![];
    let mut k = 0;
    while n > 0 {
        if n % 1000 > 0 {
            // (Past the trillions JavaScript wrote "undefined"; cardinal never gets there.)
            parts.insert(0, en999(n % 1000) + EN_BIG.get(k).copied().unwrap_or("undefined"));
        }
        k += 1;
        n /= 1000;
    }
    parts.join(" ")
}
#[rustfmt::skip]
pub const DE1: [&str; 20] = [
    "null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf",
    "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn",
];
const DE10: [&str; 10] =
    ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig", "neunzig"];
pub fn de99(n: u64) -> String {
    if n < 20 {
        return DE1[n as usize].into();
    }
    let tens = DE10[(n / 10) as usize];
    match n % 10 {
        0 => tens.into(),
        1 => format!("einund{tens}"),
        u => format!("{}und{tens}", DE1[u as usize]),
    }
}
/// Up to 999; `before`: a word follows in the same compound ("dreihunderteintausend"). A final "eins" after
/// "hundert" or "tausend" stands apart: the voice said "dreihunderteins" as "dreihundert-teins", and "dreihundert
/// eins" right (heard back by the recogniser, both voices).
fn de999(n: u64, before: bool) -> String {
    let (h, r) = (n / 100, n % 100);
    let head = match h {
        0 => String::new(),
        1 => "einhundert".into(),
        _ => format!("{}hundert", DE1[h as usize]),
    };
    let tail = match r {
        1 if before => "ein".into(),
        1 if h > 0 => " eins".into(),
        1 => "eins".into(),
        0 => String::new(),
        _ => de99(r),
    };
    head + &tail
}
const DE_BIG: [(u64, &str, &str); 3] = [
    (1_000_000_000_000, "Billion", "Billionen"),
    (1_000_000_000, "Milliarde", "Milliarden"),
    (1_000_000, "Million", "Millionen"),
];
pub fn de_int(mut n: u64) -> String {
    if n == 0 {
        return "null".into();
    }
    let mut words = vec![];
    for (v, one, many) in DE_BIG {
        let q = n / v;
        if q > 0 {
            words.push(if q == 1 {
                format!("eine {one}")
            } else {
                let w = de_int(q);
                let w = w.strip_suffix(" eins").or(w.strip_suffix("eins")).map_or(w.clone(), |s| format!("{s}ein"));
                format!("{w} {many}")
            });
            n %= v;
        }
    }
    if n > 0 {
        let (t, r) = (n / 1000, n % 1000);
        let head = match t {
            0 => String::new(),
            1 => "eintausend".into(),
            _ => format!("{}tausend", de999(t, true)),
        };
        let tail = if r == 1 && t > 0 {
            " eins".into()
        } else if r > 0 {
            de999(r, false)
        } else {
            String::new()
        };
        words.push(head + &tail);
    }
    words.join(" ")
}
/// A gender for German "ein"/"eine" before a noun.
#[derive(Clone, Copy, PartialEq)]
pub enum G {
    M,
    F,
}
/// A whole number in words; in German, 1 before a noun is "ein" or "eine" (`g`). Past 15 digits: the digits.
pub fn cardinal(digits: &str, lang: Lang, g: Option<G>) -> String {
    // (digits.replace(/^0+(?=\d)/, ""))
    let z = digits.len() - digits.trim_start_matches('0').len();
    let z = if z > 0 && !digits[z..].starts_with(|c: char| c.is_ascii_digit()) { z - 1 } else { z };
    let d = &digits[z..];
    if crate::base::js::len(d) > 15 {
        return digit_by_digit(d, lang);
    }
    let n: u64 = d.parse().unwrap_or(0);
    if lang.is_de() && n == 1 {
        if let Some(g) = g {
            return if g == G::F { "eine" } else { "ein" }.into();
        }
    }
    if lang.is_de() { de_int(n) } else { en_int(n) }
}
pub fn digit_by_digit(s: &str, lang: Lang) -> String {
    let words = if lang.is_de() { &DE1 } else { &EN1 };
    s.chars().filter(char::is_ascii_digit).map(|c| words[(c as u8 - b'0') as usize]).collect::<Vec<_>>().join(" ")
}
/// "first", "twenty-first", "hundredth"; "erste", "einundzwanzigsten" (German `end`: "e", "en", "er").
pub fn ordinal(n: u64, lang: Lang, end: &str) -> String {
    if lang == Lang::En {
        let w = en_int(n);
        let at = w.rfind(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).map_or(0, |i| i + 1);
        let last = &w[at..];
        let o = match last {
            "one" => "first".into(),
            "two" => "second".into(),
            "three" => "third".into(),
            "five" => "fifth".into(),
            "eight" => "eighth".into(),
            "nine" => "ninth".into(),
            "twelve" => "twelfth".into(),
            _ => match last.strip_suffix('y') {
                Some(s) => format!("{s}ieth"),
                None => format!("{last}th"),
            },
        };
        return format!("{}{o}", &w[..at]);
    }
    let r = n % 100;
    if r > 0 && r < 20 {
        const STEM: [&str; 13] = [
            "", "erst", "zweit", "dritt", "viert", "fünft", "sechst", "siebt", "acht", "neunt", "zehnt", "elft",
            "zwölft",
        ];
        let stem = STEM.get(r as usize).map_or_else(|| format!("{}t", DE1[r as usize]), |s| s.to_string());
        let head = if n >= 100 { de_int(n - r) } else { String::new() };
        return format!("{head}{stem}{end}");
    }
    format!("{}st{end}", de_int(n))
}
/// A year: "twenty twenty-five", "two thousand five", "nineteen oh five"; "zweitausendfünfundzwanzig",
/// "neunzehnhundertneunundneunzig".
pub fn year(n: u64, lang: Lang) -> String {
    let (hi, lo) = (n / 100, n % 100);
    if lang.is_de() {
        if (1100..2000).contains(&n) {
            return format!("{}hundert{}", de99(hi), if lo > 0 { de99(lo) } else { String::new() });
        }
        return de_int(n);
    }
    if (2000..2010).contains(&n) || n % 1000 == 0 {
        return en_int(n);
    }
    let rest = match lo {
        0 => "hundred".into(),
        1..10 => format!("oh {}", EN1[lo as usize]),
        _ => en99(lo),
    };
    format!("{} {rest}", en99(hi))
}
