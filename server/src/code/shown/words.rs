// What a change brought, read from the lines it added: the words a person would see (a button's text, a label), the
// names that end up in what the browser loads (classes, texts), and the style properties.
use super::files::Sort;
use crate::base::*;

fn push(list: &mut Vec<String>, word: &str) {
    let word = js::one_line(word);
    if js::len(&word) >= 3 && re!(r"[A-Za-z]{2}").is_match(&word) && !list.contains(&word) && list.len() < 40 {
        list.push(word);
    }
}
/// A line that never reaches the page: a comment, an import, what's written to the log or thrown.
fn silent(line: &str) -> bool {
    re!(r"^\s*(//|/\*|\*|\{/\*|<!--|import\b|export\s+(\*|\{).*\bfrom\b)|\bconsole\.|\bthrow\b|\bError\(|\brequire\(")
        .is_match(line)
}

/// The words a person would see in these lines: text between tags, labels, and quoted texts that read like a text (a
/// capital first, or several words).
pub fn seen_words(lines: &[String], sort: Sort) -> Vec<String> {
    let mut out = vec![];
    if sort == Sort::Style {
        return out;
    }
    for line in lines.iter().filter(|l| !silent(l)) {
        let mut between = false;
        for m in re!(r"(?:^|[^=\s])>([^<>{}=;()]+)(?:<|\{|$)").captures_iter(line) {
            push(&mut out, &m[1]);
            between = true;
        }
        for m in re!(r#"([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')"#).captures_iter(line) {
            if re!(r"^(aria-label|alt|title|label|placeholder|value|textContent|innerText)$").is_match(&m[1]) {
                push(&mut out, m.get(2).or(m.get(3)).map_or("", |x| x.as_str()));
            }
        }
        // (Not an attribute's value: those were looked at by their name.)
        for m in re!(r#"(^|[^=\w]|\s=\s*|\?\s*|:\s*)(?:"([^"<>{}]*)"|'([^'<>{}]*)'|`([^`<>]*)`)"#).captures_iter(line) {
            let said = m.get(2).or(m.get(3)).or(m.get(4)).map_or("", |x| x.as_str());
            if re!(r"^[A-Z][a-z]").is_match(said) && !said.contains(['/', '\\']) {
                // (A template's fixed part: up to its first value.)
                push(&mut out, said.split("${").next().unwrap_or(""));
            }
        }
        // (A line of text by itself, in markup.)
        if sort == Sort::Markup && !between && re!(r"^\s*[A-Z][\w',.!? -]*\s[\w',.!? -]+$").is_match(line) {
            push(&mut out, line);
        }
    }
    out
}

/// Names in these lines that stay as they are in what the browser loads, however it was built: classes and ids, and
/// the texts' plain parts.
pub fn kept_names(lines: &[String], sort: Sort) -> Vec<String> {
    let mut out = vec![];
    if sort == Sort::Style {
        for line in lines.iter().filter(|l| !silent(l)) {
            // (Only in a rule's selector: "url(a.png)" and "#fffaaa" are no names.)
            let selector = match line.split_once('{') {
                Some((before, _)) => before,
                None if line.trim_end().ends_with(',') && !line.contains(": ") => line,
                None => continue,
            };
            for m in re!(r"[.#]([A-Za-z][\w-]{3,})").captures_iter(selector) {
                push(&mut out, &m[1]);
            }
        }
        return out;
    }
    for line in lines.iter().filter(|l| !silent(l)) {
        for m in re!(r#"\b(?:class|className|id)\s*=\s*(?:"([^"]*)"|'([^']*)')"#).captures_iter(line) {
            for name in m.get(1).or(m.get(2)).map_or("", |x| x.as_str()).split_whitespace() {
                push(&mut out, name);
            }
        }
    }
    // (A text as far as it's plain letters: "Loading…" may be written "Loading\u2026" once built.)
    for text in seen_words(lines, sort) {
        if let Some(m) = re!(r"[A-Za-z][A-Za-z ]{2,}[A-Za-z]").find(&text) {
            push(&mut out, m.as_str());
        }
    }
    out
}

/// The style properties these lines set ("background", "--bg").
pub fn properties(lines: &[String]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for line in lines.iter().filter(|l| !silent(l)) {
        // (After a selector: "a:hover {" sets nothing.)
        let sets = line.split_once('{').map_or(line.as_str(), |(_, after)| after);
        if sets.trim_end().ends_with(',') {
            continue;
        }
        for m in re!(r"(?:^|;)\s*(--[\w-]+|-?[a-z][a-z-]*)\s*:").captures_iter(sets) {
            if !out.iter().any(|p| *p == m[1]) {
                out.push(m[1].to_string());
            }
        }
    }
    out
}
