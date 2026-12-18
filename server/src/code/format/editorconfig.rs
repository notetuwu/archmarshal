// What .editorconfig files say about a file's indentation, width and line ends (as Prettier reads them): the nearest
// win over those above, up to one marked "root = true"; and the globs they, and .prettierignore, are written in.
use super::style::Style;
use crate::base::*;
use std::path::Path;

/// A glob as a regular expression over a path with "/" ("*" stays within a folder, "**" doesn't, {a,b} is either).
pub fn glob(g: &str) -> Option<regex::Regex> {
    let mut out = String::from("^");
    let (mut chars, mut depth) = (g.chars().peekable(), 0);
    while let Some(c) = chars.next() {
        match c {
            '*' if chars.peek() == Some(&'*') => {
                chars.next();
                if chars.peek() == Some(&'/') {
                    chars.next();
                    out.push_str("(?:.*/)?");
                } else {
                    out.push_str(".*");
                }
            }
            '*' => out.push_str("[^/]*"),
            '?' => out.push_str("[^/]"),
            '{' => {
                depth += 1;
                out.push_str("(?:");
            }
            '}' if depth > 0 => {
                depth -= 1;
                out.push(')');
            }
            ',' if depth > 0 => out.push('|'),
            '[' => {
                let mut class = String::from("[");
                for d in chars.by_ref() {
                    class.push(if d == '!' && class.len() == 1 { '^' } else { d });
                    if d == ']' {
                        break;
                    }
                }
                out.push_str(&class);
            }
            c => out.push_str(&regex::escape(&c.to_string())),
        }
    }
    out.push('$');
    regex::Regex::new(&out).ok()
}

/// The settings for `file` from the .editorconfig files above it.
pub fn editorconfig(file: &Path) -> Style {
    let mut found = vec![];
    for d in file.ancestors().skip(1) {
        let Ok(text) = std::fs::read_to_string(d.join(".editorconfig")) else { continue };
        let root = text.lines().any(|l| re!(r"(?i)^\s*root\s*=\s*true\s*$").is_match(l));
        found.push((d.to_path_buf(), text));
        if root {
            break;
        }
    }
    let mut s = Style::default();
    // (From the farthest to the nearest, each section in order: what comes later wins.)
    for (dir, text) in found.iter().rev() {
        let rel = file.strip_prefix(dir).map(|r| files::text(r).replace('\\', "/")).unwrap_or_default();
        let mut on = false;
        let mut o = Map::new();
        for line in text.lines().map(str::trim) {
            if line.starts_with(['#', ';']) || line.is_empty() {
                continue;
            }
            if let Some(sec) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
                let g = if sec.contains('/') { sec.trim_start_matches('/').to_string() } else { format!("**/{sec}") };
                on = glob(&g).is_some_and(|r| r.is_match(&rel));
                continue;
            }
            let Some((k, v)) = line.split_once('=') else { continue };
            if !on {
                continue;
            }
            let (k, v) = (k.trim().to_lowercase(), v.trim().to_lowercase());
            let n = v.parse::<i64>().ok().filter(|n| *n > 0);
            match (k.as_str(), n) {
                ("indent_style", _) if v == "tab" || v == "space" => {
                    o.insert("useTabs".into(), (v == "tab").into());
                }
                ("indent_size", Some(n)) | ("tab_width", Some(n)) => {
                    o.insert("tabWidth".into(), n.into());
                }
                ("max_line_length", Some(n)) => {
                    o.insert("printWidth".into(), n.into());
                }
                ("end_of_line", _) if ["lf", "crlf", "cr"].contains(&v.as_str()) => {
                    o.insert("endOfLine".into(), v.into());
                }
                _ => {}
            }
        }
        s.take(&o);
    }
    s
}

/// Whether the nearest .prettierignore (`ignore`) leaves `file` out, as gitignore's rules go: a pattern with a "/"
/// in it counts from the file's folder, one without for any folder; a "!" takes a file back in.
pub fn ignored(ignore: &Path, file: &Path) -> bool {
    let (Some(dir), Ok(text)) = (ignore.parent(), std::fs::read_to_string(ignore)) else { return false };
    let Ok(rel) = file.strip_prefix(dir) else { return false };
    let rel = files::text(rel).replace('\\', "/");
    let mut out = false;
    for line in text.lines().map(str::trim_end) {
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (back, p) = match line.strip_prefix('!') {
            Some(p) => (true, p),
            None => (false, line),
        };
        let p = p.trim_end_matches('/');
        let g = if p.trim_start_matches('/').contains('/') || p.starts_with('/') {
            p.trim_start_matches('/').to_string()
        } else {
            format!("**/{p}")
        };
        // (A folder's pattern covers what's inside it.)
        let hit =
            glob(&g).is_some_and(|r| r.is_match(&rel)) || glob(&format!("{g}/**")).is_some_and(|r| r.is_match(&rel));
        if hit {
            out = !back;
        }
    }
    out
}
