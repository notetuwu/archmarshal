// One file's lines: code, comments and blank, by its language's comment syntax read from the start of each line (a
// comment after code on a line is code). Read byte for byte: only line ends, spaces and the comment marks matter, and
// those are the same in UTF-8 (the TypeScript read the file as Latin-1, so a 0xA0 byte counts as a space too).
use super::langs::Syntax;

#[derive(Debug, Default, PartialEq)]
pub struct Lines {
    pub code: u64,
    pub comment: u64,
    pub blank: u64,
}

/// JavaScript's trim() of a Latin-1 line.
fn trim(mut s: &[u8]) -> &[u8] {
    let space = |b: &u8| matches!(b, b'\t' | b'\n' | 0x0B | 0x0C | b'\r' | b' ' | 0xA0);
    while s.first().is_some_and(space) {
        s = &s[1..];
    }
    while s.last().is_some_and(space) {
        s = &s[..s.len() - 1];
    }
    s
}
/// Where `token` is in `s` at or after `from`.
fn find(s: &[u8], token: &[u8], from: usize) -> Option<usize> {
    if token.is_empty() || from > s.len() {
        return None;
    }
    s[from..].windows(token.len()).position(|w| w == token).map(|i| i + from)
}
fn times(s: &[u8], token: &[u8]) -> usize {
    let (mut n, mut i) = (0, find(s, token, 0));
    while let Some(k) = i {
        n += 1;
        i = find(s, token, k + token.len());
    }
    n
}

/// A line counts as a comment when it starts one or lies within a longer one.
pub fn count_lines(text: &[u8], syntax: &Syntax) -> Lines {
    let mut c = Lines::default();
    // Inside something that runs over lines: where it ends, and whether its lines count as code.
    let mut open: Option<(&[u8], bool)> = None;
    for raw in text.split(|&b| b == b'\n') {
        let line = trim(raw);
        if line.is_empty() {
            c.blank += 1;
            continue;
        }
        if let Some((end, code)) = open {
            if code {
                c.code += 1;
            } else {
                c.comment += 1;
            }
            if find(line, end, 0).is_some() {
                open = None;
            }
            continue;
        }
        if syntax.tri {
            let q: &[u8] = if line.starts_with(b"\"\"\"") {
                b"\"\"\""
            } else if line.starts_with(b"'''") {
                b"'''"
            } else {
                b""
            };
            if !q.is_empty() {
                c.comment += 1;
                if find(line, q, 3).is_none() {
                    open = Some((q, false));
                }
                continue;
            }
        }
        if syntax.line.iter().any(|t| line.starts_with(t.as_bytes())) {
            c.comment += 1;
            continue;
        }
        if let Some((a, b)) = syntax.block.iter().find(|(a, _)| line.starts_with(a.as_bytes())) {
            match find(line, b.as_bytes(), a.len()) {
                None => {
                    c.comment += 1;
                    open = Some((b.as_bytes(), false));
                }
                Some(close) if close + b.len() >= line.len() => c.comment += 1,
                Some(_) => c.code += 1, // (something follows the comment on its line)
            }
            continue;
        }
        c.code += 1;
        // (A string in triple quotes that starts on this line and doesn't end on it: its lines are code.)
        if syntax.tri {
            for q in [b"\"\"\"", b"'''"] {
                if times(line, q) % 2 == 1 {
                    open = Some((q, true));
                    break;
                }
            }
        }
    }
    // (The text after the last line end is a line only when there is some.)
    if text.is_empty() || text.ends_with(b"\n") {
        c.blank -= 1;
    }
    c
}
