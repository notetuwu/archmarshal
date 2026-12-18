// JSON as VS Code writes it (comments, trailing commas), read into plain JSON.
use crate::base::*;

/// JavaScript's \s.
fn space(c: char) -> bool {
    (c.is_whitespace() && c != '\u{85}') || c == '\u{FEFF}'
}
/// Where "*/" is from `from` on, if anywhere.
fn end_of_comment(t: &[char], from: usize) -> Option<usize> {
    (from..t.len().saturating_sub(1)).find(|&k| t[k] == '*' && t[k + 1] == '/')
}

/// JSON as VS Code writes its settings: with comments, and commas after the last entry.
pub fn parse_jsonc(text: &str) -> Res<Value> {
    let t: Vec<char> = text.chars().collect();
    let at = |k: usize| t.get(k).copied();
    let mut out = String::with_capacity(text.len());
    let mut i = usize::from(at(0) == Some('\u{FEFF}'));
    while i < t.len() {
        let c = t[i];
        if c == '"' {
            let start = i;
            i += 1;
            while i < t.len() && t[i] != '"' {
                if t[i] == '\\' {
                    i += 1;
                }
                i += 1;
            }
            out.extend(&t[start..(i + 1).min(t.len())]);
        } else if c == '/' && at(i + 1) == Some('/') {
            while i < t.len() && t[i] != '\n' {
                i += 1;
            }
            out.push('\n');
        } else if c == '/' && at(i + 1) == Some('*') {
            i = end_of_comment(&t, i + 2).map_or(t.len(), |e| e + 1);
            out.push(' ');
        } else if c == ',' {
            // (A comma with only space and comments before a closing bracket is left out.)
            let mut j = i + 1;
            loop {
                while j < t.len() && space(t[j]) {
                    j += 1;
                }
                if at(j) == Some('/') && at(j + 1) == Some('/') {
                    while j < t.len() && t[j] != '\n' {
                        j += 1;
                    }
                } else if at(j) == Some('/') && at(j + 1) == Some('*') {
                    j = end_of_comment(&t, j + 2).map_or(t.len(), |e| e + 2);
                } else {
                    break;
                }
            }
            if at(j) != Some('}') && at(j) != Some(']') {
                out.push(c);
            }
        } else {
            out.push(c);
        }
        i += 1;
    }
    Ok(serde_json::from_str(&out)?)
}
