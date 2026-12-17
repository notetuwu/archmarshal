// What a model answered, made into what goes in at the cursor: without the wrapping and the repeats models add, and no
// longer than was asked for.
use super::request::Job;
use super::settings::{MARK, sized};
use crate::base::*;

fn trim_start(s: &str) -> &str {
    s.trim_start_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{FEFF}')
}
fn trim_end(s: &str) -> &str {
    s.trim_end_matches(|c: char| (c.is_whitespace() && c != '\u{85}') || c == '\u{FEFF}')
}

pub fn tidy(raw: &str, j: &Job) -> String {
    tidy_text(raw, &j.before, &j.after, sized(j.size).lines)
}

pub fn tidy_text(raw: &str, before: &str, after: &str, most: usize) -> String {
    let t = re!(r"\r\n?").replace_all(raw, "\n");
    let t = re!(r"(?s)<think>.*?</think>").replace_all(&t, "");
    let t = re!(r"(?s)^.*</think>").replace(&t, "");
    let mut t = match re!(r"(?s)```[^\n]*\n(.*?)(?:\n```|$)").captures(&t) {
        Some(c) => c[1].to_string(),
        None => t.into_owned(),
    };
    t = t.split(MARK).collect();
    // The start of the line the cursor is in, said again.
    let line_start = before.rfind('\n').map_or(before, |k| &before[k + 1..]);
    if js::len(js::trim(line_start)) >= 2 {
        if let Some(rest) = t.strip_prefix(line_start) {
            t = rest.to_string();
        } else if js::len(trim_start(line_start)) >= 3 {
            if let Some(rest) = t.strip_prefix(trim_start(line_start)) {
                t = rest.to_string();
            }
        }
    }
    // What stands after the cursor, said again at the end: the rest of the line, or the lines that follow.
    let line_rest = trim_end(after.split('\n').next().unwrap_or(""));
    let mut k = js::len(&t).min(js::len(after)).min(600);
    while k >= 8 {
        let tail = js::cut(after, k);
        if t.ends_with(tail) && js::len(js::trim(tail)) >= 8 {
            t.truncate(t.len() - tail.len());
            break;
        }
        k -= 1;
    }
    if !line_rest.is_empty() && trim_end(&t).ends_with(line_rest) {
        let cut = trim_end(&t);
        let cut = cut[..cut.len() - line_rest.len()].to_string();
        // (A closing bracket of its own, as in "bar()" before a ")", stays: only one too many is the line's.)
        let count = |s: &str, set: &str| s.chars().filter(|c| set.contains(*c)).count();
        if js::len(line_rest) >= 2 || count(&t, ")]}") > count(&t, "([{") || !line_rest.contains([')', ']', '}']) {
            t = cut;
        }
    }
    // At the end of a line: a last line that is the very line that follows (the bracket that closes the block,
    // which the editor put there already).
    if line_rest.is_empty() && t.contains('\n') {
        let next = after.split('\n').skip(1).find(|l| !js::trim(l).is_empty());
        let te = trim_end(&t);
        let last = te.rsplit('\n').next().unwrap_or("");
        if next.is_some_and(|n| trim_end(last) == trim_end(n)) {
            t = te[..te.len() - last.len()].to_string();
        }
    }
    let lines: Vec<&str> = t.split('\n').collect();
    // (At the end of a line the suggestion may be the lines that follow: the line break in front doesn't count.)
    let Some(lead) = lines.iter().position(|l| !js::trim(l).is_empty()) else { return String::new() };
    let joined = lines[..(lead + most).min(lines.len())].join("\n");
    let t = trim_end(&joined);
    js::cut(t, 6000).to_string()
}
