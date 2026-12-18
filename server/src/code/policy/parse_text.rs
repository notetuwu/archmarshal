// What the shell does with a command's text before it's split: the texts given as input (<<EOF … EOF) taken out,
// and where a bracket closes.
use super::types::Heredoc;

/// The mark left where a text block began (parse.rs reads it back).
pub(super) const MARK: char = '\u{1}';

/// Takes the texts given as input (<<EOF … EOF) out of a command, leaving a mark where each began. None: one of them
/// doesn't end.
pub(super) fn lift_heredocs(src: &str, found: &mut Vec<Heredoc>) -> Option<String> {
    let lines: Vec<&str> = split_lines(src);
    let mut out: Vec<String> = Vec::with_capacity(lines.len());
    let mut i = 0;
    while i < lines.len() {
        let mut pending: Vec<(String, bool, usize)> = Vec::new();
        let line: Vec<char> = lines[i].chars().collect();
        let mut text = String::with_capacity(lines[i].len());
        let mut p = 0;
        while p < line.len() {
            match opener(&line, p) {
                Some((end, quoted, delim, dash)) => {
                    found.push(Heredoc { quoted, body: String::new() });
                    pending.push((delim, dash, found.len() - 1));
                    text.push_str(&format!(" {MARK}{}{MARK} ", found.len() - 1));
                    p = end;
                }
                None => {
                    text.push(line[p]);
                    p += 1;
                }
            }
        }
        out.push(text);
        for (delim, dash, n) in pending {
            let mut body: Vec<&str> = Vec::new();
            let mut ended = false;
            loop {
                i += 1;
                if i >= lines.len() {
                    break;
                }
                let l = if dash { lines[i].trim_start_matches('\t') } else { lines[i] };
                if l == delim {
                    ended = true;
                    break;
                }
                body.push(lines[i]);
            }
            if !ended {
                return None;
            }
            found[n].body = body.join("\n");
        }
        i += 1;
    }
    Some(out.join("\n"))
}

/// src.split(/\r?\n/)
fn split_lines(src: &str) -> Vec<&str> {
    let mut lines: Vec<&str> = src.split('\n').collect();
    // (The \r before a \n belongs to the break; the last line has none after it.)
    let n = lines.len() - 1;
    for l in &mut lines[..n] {
        *l = l.strip_suffix('\r').unwrap_or(l);
    }
    lines
}

/// /(?<!<)<<(-?)[ \t]*(?:'([^']+)'|"([^"]+)"|(\\?)([A-Za-z_][\w.-]*))(?!<)/ at `p`, as JavaScript matches it: where
/// it ends, whether the text is taken as it is, the word that ends it, and whether tabs before that word are allowed.
fn opener(l: &[char], p: usize) -> Option<(usize, bool, String, bool)> {
    let at = |i: usize| l.get(i).copied();
    if at(p) != Some('<') || at(p + 1) != Some('<') || (p > 0 && l[p - 1] == '<') {
        return None;
    }
    let mut q = p + 2;
    let dash = at(q) == Some('-');
    if dash {
        q += 1;
    }
    while matches!(at(q), Some(' ' | '\t')) {
        q += 1;
    }
    for quote in ['\'', '"'] {
        if at(q) == Some(quote) {
            if let Some(n) = l[q + 1..].iter().position(|&c| c == quote) {
                let close = q + 1 + n;
                if n > 0 && at(close + 1) != Some('<') {
                    return Some((close + 1, true, l[q + 1..close].iter().collect(), dash));
                }
            }
        }
    }
    let esc = at(q) == Some('\\');
    let s = if esc { q + 1 } else { q };
    if !matches!(at(s), Some(c) if c.is_ascii_alphabetic() || c == '_') {
        return None;
    }
    let mut e = s + 1;
    while matches!(at(e), Some(c) if c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-') {
        e += 1;
    }
    // (When a "<" follows, JavaScript gives back the word's last character and matches what's left.)
    if at(e) == Some('<') {
        if e - s < 2 {
            return None;
        }
        e -= 1;
    }
    Some((e, esc, l[s..e].iter().collect(), dash))
}

/// Where the bracket that opens at `open` closes (quotes and brackets inside it are stepped over). None: nowhere.
pub(super) fn closing(src: &[u16], open: usize) -> Option<usize> {
    let (mut depth, mut q) = (0i64, 0u16);
    let mut j = open;
    while j < src.len() {
        let d = src[j];
        if q != 0 {
            if d == b'\\' as u16 && q == b'"' as u16 {
                j += 1;
            } else if d == q {
                q = 0;
            }
            j += 1;
            continue;
        }
        if d == b'\\' as u16 {
            j += 2;
            continue;
        }
        if d == b'\'' as u16 || d == b'"' as u16 {
            q = d;
        } else if d == b'(' as u16 {
            depth += 1;
        } else if d == b')' as u16 {
            depth -= 1;
            if depth == 0 {
                return Some(j);
            }
        }
        j += 1;
    }
    None
}
