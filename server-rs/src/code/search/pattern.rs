// What to look for: the pattern a search's words make (plain text, a whole word, or a regular expression as
// JavaScript reads it), and the globs of the fields that say which files.
use crate::base::*;
use crate::code::workspace::common::bad;

/// A pattern, in the engine that can read it: the `regex` crate when it means the same there (no look-around or
/// back-references, nothing it reads otherwise than JavaScript), else `regress`, JavaScript's own rules.
pub enum Pat {
    Fast(regex::Regex),
    Js(regress::Regex),
}
impl Pat {
    /// The first match at or after byte `from`, as bytes.
    pub fn find(&self, s: &str, from: usize) -> Option<(usize, usize)> {
        match self {
            Pat::Fast(r) => r.find_at(s, from).map(|m| (m.start(), m.end())),
            Pat::Js(r) => r.find_from(s, from).next().map(|m| (m.start(), m.end())),
        }
    }
}

/// The JavaScript `escape` of search.ts: what's special in a pattern, with a backslash.
fn js_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        if ".*+?^${}()|[]\\".contains(c) {
            out.push('\\');
        }
        out.push(c);
    }
    out
}
fn word(c: Option<char>) -> bool {
    c.is_some_and(|c| c.is_ascii_alphanumeric() || c == '_')
}

/// The pattern for one line: every match in it, in order. A whole word asks for a word's edge only at an end of plain
/// text that is a letter or digit ("foo();" is found before a space too).
pub fn pattern_of(b: &Value) -> Res<Pat> {
    let q = js::text(b.get("query").unwrap_or(&Value::Null));
    let regex = js::truthy(b.get("regex").unwrap_or(&Value::Null));
    let case = js::truthy(b.get("matchCase").unwrap_or(&Value::Null));
    let mut src = if regex { q.clone() } else { js_escape(&q) };
    if js::truthy(b.get("wholeWord").unwrap_or(&Value::Null)) {
        let front = if regex || word(q.chars().next()) { "\\b" } else { "" };
        let back = if regex || word(q.chars().last()) { "\\b" } else { "" };
        src = format!("{front}(?:{src}){back}");
    }
    if fits_fast(&src) {
        if let Ok(r) = re::try_build(&format!("{}{src}", if case { "" } else { "(?i)" })) {
            return Ok(Pat::Fast(r));
        }
    }
    regress::Regex::with_flags(&src, if case { "" } else { "i" })
        .map(Pat::Js)
        .map_err(|e| bad(400, &format!("That isn't a regular expression: {}", v8_words(&src, &e.text))))
}

/// Whether the `regex` crate reads the pattern as JavaScript does (when it reads it at all): only escapes and groups
/// that mean the same in both.
fn fits_fast(src: &str) -> bool {
    let c: Vec<char> = src.chars().collect();
    let hex = |from: usize, n: usize| (from..from + n).all(|k| c.get(k).is_some_and(char::is_ascii_hexdigit));
    let mut i = 0;
    while i < c.len() {
        match c[i] {
            '\\' => {
                let Some(&n) = c.get(i + 1) else { return false };
                let same = "dDwWsSbnrtfv".contains(n)
                    || (n.is_ascii_punctuation())
                    || (n == 'x' && hex(i + 2, 2))
                    || (n == 'u' && hex(i + 2, 4));
                if !same {
                    return false;
                }
                i += 2;
                continue;
            }
            '(' if c.get(i + 1) == Some(&'?') => {
                let named = c.get(i + 2) == Some(&'<') && !matches!(c.get(i + 3), Some('=' | '!'));
                if c.get(i + 2) != Some(&':') && !named {
                    return false;
                }
            }
            '{' if c.get(i + 1) == Some(&',') => return false,
            _ => {}
        }
        i += 1;
    }
    true
}

/// regress's words for a pattern it can't read, as V8 says them (what the page showed before).
fn v8_words(src: &str, text: &str) -> String {
    let opens = src.matches('(').count() - src.matches("\\(").count();
    let closes = src.matches(')').count() - src.matches("\\)").count();
    match text {
        "Unbalanced parenthesis" if closes > opens => "Unmatched ')'",
        "Unbalanced parenthesis" => "Unterminated group",
        "Unbalanced bracket" => "Unterminated character class",
        "Quantifier not allowed here" | "Invalid atom character" => "Nothing to repeat",
        "Invalid quantifier" => "numbers out of order in {} quantifier",
        "Invalid character range" => "Range out of order in character class",
        "Incomplete escape" => "\\ at end of pattern",
        "Invalid group modifier" => "Invalid group",
        "Invalid token at named capture group identifier" => "Invalid capture group name",
        other => other,
    }
    .to_string()
}

/// Globs, separated by commas, as one test of a path. A name without a slash is a file or folder of that name
/// anywhere ("*.ts", "tests"); with a slash, that stretch of the path anywhere ("src/code"); with "./" in front, from
/// the top of the folder. A folder means all that's in it.
pub fn globs_of(raw: &Value) -> Option<Vec<regex::Regex>> {
    let raw = raw.as_str().filter(|r| !js::trim(r).is_empty())?;
    let mut parts = Vec::new();
    let (mut depth, mut cur) = (0usize, String::new());
    for ch in raw.chars() {
        match ch {
            '{' => depth += 1,
            '}' => depth = depth.saturating_sub(1),
            _ => {}
        }
        if ch == ',' && depth == 0 {
            parts.push(std::mem::take(&mut cur));
        } else {
            cur.push(ch);
        }
    }
    parts.push(cur);
    let mut tests = Vec::new();
    for g in parts {
        let g = js::trim(&g).replace('\\', "/");
        if g.is_empty() {
            continue;
        }
        let top = re!(r"^\.?/").is_match(&g);
        let g = re!(r"/+$").replace(&re!(r"^\.?/+").replace(&g, ""), "").into_owned();
        if g.is_empty() {
            continue;
        }
        let out = glob_pattern(&g);
        if let Ok(t) = re::try_build(&format!("(?i){}{out}(?:/|$)", if top { "^" } else { "(?:^|/)" })) {
            tests.push(t);
        }
    }
    (!tests.is_empty()).then_some(tests)
}
fn glob_pattern(g: &str) -> String {
    let c: Vec<char> = g.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < c.len() {
        match c[i] {
            '*' if c.get(i + 1) == Some(&'*') => {
                i += 1;
                if c.get(i + 1) == Some(&'/') {
                    i += 1;
                    out.push_str("(?:.*/)?");
                } else {
                    out.push_str(".*");
                }
            }
            '*' => out.push_str("[^/]*"),
            '?' => out.push_str("[^/]"),
            '{' => match c[i..].iter().position(|&x| x == '}').map(|k| i + k) {
                Some(end) if end > i => {
                    let inner: String = c[i + 1..end].iter().collect();
                    let alts: Vec<String> =
                        inner.split(',').map(|s| js_escape(js::trim(s)).replace("\\*", "[^/]*")).collect();
                    out.push_str(&format!("(?:{})", alts.join("|")));
                    i = end;
                }
                _ => out.push_str("\\{"),
            },
            ch => out.push_str(&js_escape(&ch.to_string())),
        }
        i += 1;
    }
    out
}
pub fn test(globs: &[regex::Regex], rel: &str) -> bool {
    globs.iter().any(|t| t.is_match(rel))
}
