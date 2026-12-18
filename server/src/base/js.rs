// JavaScript's rules for text and values, where the port has to give the same result: lengths and cuts count UTF-16
// units, numbers print without a ".0", String(x), encodeURIComponent.
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, percent_decode_str, utf8_percent_encode};
use serde::Serialize;
use serde_json::Value;

/// s.length
pub fn len(s: &str) -> usize {
    if s.is_ascii() { s.len() } else { s.chars().map(char::len_utf16).sum() }
}
/// The byte a UTF-16 index is at (inside a pair: the character's start).
pub fn at(s: &str, unit: usize) -> usize {
    if s.is_ascii() {
        return unit.min(s.len());
    }
    let mut n = 0;
    for (i, c) in s.char_indices() {
        n += c.len_utf16();
        if n > unit {
            return i;
        }
    }
    s.len()
}
/// The UTF-16 index of a byte.
pub fn unit(s: &str, byte: usize) -> usize {
    len(&s[..byte])
}
/// s.slice(0, n)
pub fn cut(s: &str, n: usize) -> &str {
    // (No text has more units than bytes: most are short enough to need no counting.)
    if s.len() <= n { s } else { &s[..at(s, n)] }
}
/// s.slice(from): a negative one counts from the end.
pub fn from(s: &str, from: isize) -> &str {
    slice(s, from, isize::MAX)
}
/// s.slice(from, to)
pub fn slice(s: &str, from: isize, to: isize) -> &str {
    let n = len(s) as isize;
    let fix = |i: isize| if i < 0 { (n + i).max(0) } else { i.min(n) } as usize;
    let (a, b) = (at(s, fix(from)), at(s, fix(to)));
    if a < b { &s[a..b] } else { "" }
}
/// s.replace(/\s+/g, " ").trim()
pub fn one_line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}
/// s.trim() (which takes the byte order mark too)
pub fn trim(s: &str) -> &str {
    s.trim_matches(|c: char| c.is_whitespace() || c == '\u{FEFF}')
}

/// A number as JavaScript prints it: 3, not 3.0.
pub fn num(n: f64) -> String {
    if n == n.trunc() && n.abs() < 1e15 {
        return format!("{}", n as i64);
    }
    if n.is_nan() {
        return "NaN".into();
    }
    if n.is_infinite() {
        return if n > 0.0 { "Infinity" } else { "-Infinity" }.into();
    }
    if n.abs() >= 1e21 || n.abs() < 1e-6 {
        let e = format!("{n:e}");
        return if e.contains("e-") { e } else { e.replace('e', "e+") };
    }
    format!("{n}")
}
/// n.toLocaleString("en"): 12,345.678
pub fn grouped(n: f64) -> String {
    let s = num((n * 1000.0).round() / 1000.0);
    let (sign, s) = s.strip_prefix('-').map_or(("", s.as_str()), |r| ("-", r));
    let (whole, rest) = s.split_once('.').map_or((s, String::new()), |(a, b)| (a, format!(".{b}")));
    let mut out = String::new();
    for (i, c) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 {
            out.push(',');
        }
        out.push(c);
    }
    format!("{sign}{out}{rest}")
}
/// Number(x): NaN for what isn't one.
pub fn number(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().unwrap_or(f64::NAN),
        Value::Bool(b) => f64::from(*b),
        Value::Null => 0.0,
        Value::String(s) => {
            let s = trim(s);
            if s.is_empty() {
                0.0
            } else if let Some(h) = s.strip_prefix("0x") {
                u64::from_str_radix(h, 16).map_or(f64::NAN, |n| n as f64)
            } else if re!(r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$").is_match(s) {
                s.parse().unwrap_or(f64::NAN)
            } else {
                f64::NAN
            }
        }
        _ => f64::NAN,
    }
}
/// Number(x) of what may not be there at all: a missing one is NaN (Number(undefined)), where null is 0.
pub fn number_of(v: Option<&Value>) -> f64 {
    v.map_or(f64::NAN, number)
}
/// String(x), a missing one (null) being "".
pub fn text(v: &Value) -> String {
    match v {
        Value::Null => String::new(),
        Value::String(s) => s.clone(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => num(n.as_f64().unwrap_or(0.0)),
        Value::Array(a) => a.iter().map(text).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}
/// !!x
pub fn truthy(v: &Value) -> bool {
    match v {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|n| n != 0.0 && !n.is_nan()),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}
/// JSON.stringify(x)
pub fn json(v: &impl Serialize) -> String {
    serde_json::to_string(v).unwrap_or_else(|_| "null".into())
}
/// JSON.stringify(x, null, 2)
pub fn json2(v: &impl Serialize) -> String {
    serde_json::to_string_pretty(v).unwrap_or_else(|_| "null".into())
}

const COMPONENT: &AsciiSet = &NON_ALPHANUMERIC
    .remove(b'-')
    .remove(b'_')
    .remove(b'.')
    .remove(b'!')
    .remove(b'~')
    .remove(b'*')
    .remove(b'\'')
    .remove(b'(')
    .remove(b')');
/// encodeURIComponent(s)
pub fn encode(s: &str) -> String {
    utf8_percent_encode(s, COMPONENT).to_string()
}
/// decodeURIComponent(s): None where that would throw.
pub fn decode(s: &str) -> Option<String> {
    if rx!(r"%(?![0-9a-fA-F]{2})").find(s).is_some() {
        return None;
    }
    percent_decode_str(s).decode_utf8().ok().map(|s| s.into_owned())
}

/// Date.now()
pub fn now() -> i64 {
    chrono::Utc::now().timestamp_millis()
}
/// new Date(ms).toISOString()
pub fn iso(ms: i64) -> String {
    chrono::DateTime::from_timestamp_millis(ms).unwrap_or_default().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}
/// stat.mtimeMs, and the like
pub fn ms(t: std::io::Result<std::time::SystemTime>) -> f64 {
    t.ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0.0, |d| d.as_nanos() as f64 / 1e6)
}
/// crypto.randomUUID()
pub fn uuid() -> String {
    uuid::Uuid::new_v4().to_string()
}
/// crypto.randomBytes(n)
pub fn random(n: usize) -> Vec<u8> {
    let mut b = vec![0; n];
    getrandom::fill(&mut b).expect("the system's random numbers");
    b
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn counts_as_javascript_does() {
        assert_eq!((len("a😀é"), cut("a😀é", 3), slice("héllo", -3, -1)), (4, "a😀", "ll"));
        assert_eq!(
            (num(3.0), num(0.1), num(1e21), num(1e-7)),
            ("3".into(), "0.1".into(), "1e+21".into(), "1e-7".into())
        );
        assert_eq!((grouped(1234567.0), grouped(-999.5)), ("1,234,567".into(), "-999.5".into()));
        assert_eq!(
            (encode("a b/é'"), decode("%C3%A9"), decode("%zz")),
            ("a%20b%2F%C3%A9'".into(), Some("é".into()), None)
        );
        assert!(number(&Value::String("12px".into())).is_nan());
        assert!(number_of(None).is_nan() && number_of(Some(&Value::Null)) == 0.0);
    }
}
