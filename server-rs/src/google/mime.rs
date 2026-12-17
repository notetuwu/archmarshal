// Building an email for Gmail (RFC 822): what the person wrote, its headers' words and addresses, and its parts.
use super::MailFile;
use super::parse::{sender, split_outside_quotes};
use crate::base::*;
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use std::cell::Cell;

thread_local! {
    /// For tests: "random" bytes that are each this number, one more every time (so boundaries can be compared).
    pub static FIXED: Cell<Option<u8>> = const { Cell::new(None) };
}
/// crypto.randomBytes(n) as hex.
pub fn random_hex(n: usize) -> String {
    match FIXED.get() {
        Some(k) => {
            FIXED.set(Some(k.wrapping_add(1)));
            hex::encode(vec![k; n])
        }
        None => hex::encode(js::random(n)),
    }
}

/// `String(s ?? "")` on one line, at most `max` long.
pub fn one_line(s: &str, max: usize) -> String {
    let s = re!(r"[\r\n\x00]+").replace_all(s, " ");
    js::cut(js::trim(&s), max).to_string()
}
/// A header's words: as they are when plain, else as encoded words (RFC 2047), a few characters each.
pub fn words(s: &str) -> String {
    if s.chars().all(|c| (' '..='~').contains(&c)) {
        return s.to_string();
    }
    let chars: Vec<char> = s.chars().collect();
    let out: Vec<String> = chars
        .chunks(12)
        .map(|c| format!("=?UTF-8?B?{}?=", STANDARD.encode(c.iter().collect::<String>().as_bytes())))
        .collect();
    out.join("\r\n ")
}
/// "Ann <a@b.c>, d@e.f" as a header's value; fails on anything that isn't an address.
pub fn addresses(list: &str, field: &str) -> Res<String> {
    let mut out = vec![];
    for one in split_outside_quotes(&one_line(list, 2000), &[',', ';']) {
        let one = js::trim(&one);
        if one.is_empty() {
            continue;
        }
        let who = sender(one);
        let address = if who.address.is_empty() { one.to_string() } else { who.address.clone() };
        if !re!(r#"^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$"#).is_match(&address) {
            bail!("\"{one}\" ({field}) isn't an email address.");
        }
        out.push(if !who.name.is_empty() && who.name != address {
            let name =
                if re!(r"^[\w .'-]+$").is_match(&who.name) { format!("\"{}\"", who.name) } else { words(&who.name) };
            format!("{name} <{address}>")
        } else {
            address
        });
    }
    Ok(out.join(", "))
}
/// Base64 in lines of 76.
pub fn wrapped(data: &[u8]) -> String {
    let s = STANDARD.encode(data);
    let mut out = String::with_capacity(s.len() + s.len() / 76 * 2);
    let mut rest = s.as_str();
    while rest.len() >= 76 {
        out.push_str(&rest[..76]);
        out.push_str("\r\n");
        rest = &rest[76..];
    }
    out.push_str(rest);
    out
}
pub fn quoted(text: &str) -> String {
    text.split('\n')
        .map(|l| if l.is_empty() { ">".to_string() } else { format!("> {l}") })
        .collect::<Vec<_>>()
        .join("\n")
}
pub fn escaped(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' | '<' | '>' | '"' => out.push_str(&format!("&#{};", c as u32)),
            c => out.push(c),
        }
    }
    out
}
/// Formatted text as it may go into an email: nothing that runs.
pub fn tame(html: &str) -> String {
    let s = re!(r"(?i)<script\b[\s\S]*?</script\s*>|<iframe\b[\s\S]*?</iframe\s*>|<object\b[\s\S]*?</object\s*>|<embed\b[\s\S]*?</embed\s*>|<form\b[\s\S]*?</form\s*>").replace_all(html, "");
    let s = re!(r"(?i)<(script|iframe|object|embed|form|meta|link|base)\b[^>]*>").replace_all(&s, "");
    let s = re!(r#"(?i)\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)"#).replace_all(&s, "");
    re!(r#"(?i)(href|src)\s*=\s*(["']?)\s*javascript:[^"'>\s]*"#).replace_all(&s, "${1}=${2}#").into_owned()
}
/// Another email's layout as it goes under a reply or a forward: what's inside its body.
pub fn inner(html: &str) -> String {
    let s = tame(html);
    let s = re!(r"(?i)<!doctype[^>]*>").replace_all(&s, "");
    let s = re!(r"(?i)</?(html|body|head)\b[^>]*>").replace_all(&s, "");
    re!(r"(?i)<title\b[\s\S]*?</title\s*>").replace_all(&s, "").into_owned()
}
pub fn piece(headers: &[String], body: &str) -> String {
    format!("{}\r\n\r\n{body}", headers.join("\r\n"))
}
pub fn several(kind: &str, parts: &[String]) -> String {
    let edge = format!("=_{kind}_{}", random_hex(12));
    let inside: String = parts.iter().map(|p| format!("--{edge}\r\n{p}\r\n")).collect();
    piece(&[format!("Content-Type: multipart/{kind}; boundary=\"{edge}\"")], &format!("{inside}--{edge}--\r\n"))
}
/// A file's name: plain for programs that only read that, and in full beside it (RFC 2231).
pub fn named(f: &MailFile, how: &str) -> Vec<String> {
    let mut ascii = String::new();
    for c in f.name.chars() {
        if !(' '..='~').contains(&c) {
            ascii.push_str(&"_".repeat(c.len_utf16()));
        } else if c == '"' || c == '\\' {
            ascii.push('_');
        } else {
            ascii.push(c);
        }
    }
    let full = js::encode(&f.name).replace('\'', "%27").replace('(', "%28").replace(')', "%29").replace('*', "%2A");
    vec![
        format!("Content-Type: {}; name=\"{ascii}\"", f.kind),
        format!("Content-Disposition: {how}; filename=\"{ascii}\"; filename*=UTF-8''{full}"),
        "Content-Transfer-Encoding: base64".into(),
    ]
}
