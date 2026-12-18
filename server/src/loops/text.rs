// Small helpers for text, as the TypeScript's string methods do it.
use crate::base::js;
use serde_json::Value;

/// One line, at most `n` characters (with "…" when cut).
pub fn cut_to(s: &str, n: usize) -> String {
    let one = js::one_line(s);
    if js::len(&one) > n { format!("{}…", js::cut(&one, n - 1)) } else { one }
}
/// The end of a text, at most `n` characters.
pub fn tail(s: &str, n: usize) -> String {
    if js::len(s) > n { format!("…{}", js::from(s, -(n as isize))) } else { s.to_string() }
}
/// A number as JSON keeps it: whole ones without ".0".
pub fn num(n: f64) -> Value {
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 9e15 { Value::from(n as i64) } else { Value::from(n) }
}
/// text.split(/(?<=[.!?])\s+/): the sentences, as far as they can be told apart.
pub fn sentences(text: &str) -> Vec<&str> {
    let space = |c: char| c.is_whitespace() || c == '\u{feff}';
    let (mut out, mut from, mut prev) = (Vec::new(), 0, None::<char>);
    let mut it = text.char_indices().peekable();
    while let Some((i, c)) = it.next() {
        if space(c) && matches!(prev, Some('.' | '!' | '?')) {
            out.push(&text[from..i]);
            let mut end = i + c.len_utf8();
            while let Some(&(j, d)) = it.peek().filter(|(_, d)| space(*d)) {
                end = j + d.len_utf8();
                it.next();
            }
            from = end;
            prev = None;
            continue;
        }
        prev = Some(c);
    }
    out.push(&text[from..]);
    out
}
/// s.slice(0, s.lastIndexOf("\n", at) + 1): what's before the last line break at or before `at`, with it.
pub fn upto_line(s: &str, at: usize) -> &str {
    let b = js::at(s, at);
    let nl = if s.as_bytes().get(b) == Some(&b'\n') { Some(b) } else { s[..b].rfind('\n') };
    nl.map_or("", |n| &s[..n + 1])
}
/// regress's pattern used as a separator: text.split(re).
pub fn split_rx<'a>(re: &regress::Regex, text: &'a str) -> Vec<&'a str> {
    let (mut out, mut from) = (Vec::new(), 0);
    for m in re.find_iter(text) {
        let r = m.range();
        if r.is_empty() {
            continue;
        }
        out.push(&text[from..r.start]);
        from = r.end;
    }
    out.push(&text[from..]);
    out
}
