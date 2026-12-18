// Node's path.relative, both flavours, unit by unit.
use super::{WIN, resolve_posix, resolve_win, text, units};

/// path.relative(from, to)
pub fn relative(from: &str, to: &str) -> String {
    if from == to {
        return String::new();
    }
    if WIN { relative_win(from, to) } else { relative_posix(from, to) }
}

fn relative_posix(from: &str, to: &str) -> String {
    let (from, to) = (units(&resolve_posix(&[from])), units(&resolve_posix(&[to])));
    if from == to {
        return String::new();
    }
    let slash = b'/' as u16;
    let (from_start, from_end, to_start) = (1usize, from.len(), 1usize);
    let from_len = from_end - from_start;
    let to_len = to.len() - to_start;
    let length = from_len.min(to_len);
    let mut last_common: isize = -1;
    let mut i = 0;
    while i < length {
        let c = from[from_start + i];
        if c != to[to_start + i] {
            break;
        } else if c == slash {
            last_common = i as isize;
        }
        i += 1;
    }
    if i == length {
        if to_len > length {
            if to[to_start + i] == slash {
                return text(&to[to_start + i + 1..]);
            }
            if i == 0 {
                return text(&to[to_start + i..]);
            }
        } else if from_len > length {
            if from[from_start + i] == slash {
                last_common = i as isize;
            } else if i == 0 {
                last_common = 0;
            }
        }
    }
    let mut out = String::new();
    let mut k = (from_start as isize + last_common + 1) as usize;
    while k <= from_end {
        if k == from_end || from[k] == slash {
            out.push_str(if out.is_empty() { ".." } else { "/.." });
        }
        k += 1;
    }
    let rest = (to_start as isize + last_common).max(0) as usize;
    format!("{out}{}", text(&to[rest.min(to.len())..]))
}

fn relative_win(from: &str, to: &str) -> String {
    let (from_orig, to_orig) = (resolve_win(&[from]), resolve_win(&[to]));
    if from_orig == to_orig {
        return String::new();
    }
    let (from_l, to_l) = (from_orig.to_lowercase(), to_orig.to_lowercase());
    if from_l == to_l {
        return String::new();
    }
    let (fo, to_u) = (units(&from_orig), units(&to_orig));
    let (from, to) = (units(&from_l), units(&to_l));
    if fo.len() != from.len() || to_u.len() != to.len() {
        let mut fs: Vec<&str> = from_orig.split('\\').collect();
        let mut ts: Vec<&str> = to_orig.split('\\').collect();
        if fs.last() == Some(&"") {
            fs.pop();
        }
        if ts.last() == Some(&"") {
            ts.pop();
        }
        let length = fs.len().min(ts.len());
        let mut i = 0;
        while i < length && fs[i].to_lowercase() == ts[i].to_lowercase() {
            i += 1;
        }
        if i == 0 {
            return to_orig;
        } else if i == length {
            if ts.len() > length {
                return ts[i..].join("\\");
            }
            if fs.len() > length {
                return format!("{}..", "..\\".repeat(fs.len() - 1 - i));
            }
            return String::new();
        }
        return format!("{}{}", "..\\".repeat(fs.len() - i), ts[i..].join("\\"));
    }
    let bs = b'\\' as u16;
    let mut from_start = 0;
    while from_start < from.len() && from[from_start] == bs {
        from_start += 1;
    }
    let mut from_end = from.len();
    while from_end > from_start + 1 && from[from_end - 1] == bs {
        from_end -= 1;
    }
    let from_len = from_end - from_start;
    let mut to_start = 0;
    while to_start < to.len() && to[to_start] == bs {
        to_start += 1;
    }
    let mut to_end = to.len();
    while to_end > to_start + 1 && to[to_end - 1] == bs {
        to_end -= 1;
    }
    let to_len = to_end - to_start;
    let length = from_len.min(to_len);
    let mut last_common: isize = -1;
    let mut i = 0;
    while i < length {
        let c = from[from_start + i];
        if c != to[to_start + i] {
            break;
        } else if c == bs {
            last_common = i as isize;
        }
        i += 1;
    }
    if i != length {
        if last_common == -1 {
            return to_orig;
        }
    } else {
        if to_len > length {
            if to[to_start + i] == bs {
                return text(&to_u[to_start + i + 1..]);
            }
            if i == 2 {
                return text(&to_u[to_start + i..]);
            }
        }
        if from_len > length {
            if from[from_start + i] == bs {
                last_common = i as isize;
            } else if i == 2 {
                last_common = 3;
            }
        }
        if last_common == -1 {
            last_common = 0;
        }
    }
    let mut out = String::new();
    let mut k = (from_start as isize + last_common + 1) as usize;
    while k <= from_end {
        if k == from_end || from[k] == bs {
            out.push_str(if out.is_empty() { ".." } else { "\\.." });
        }
        k += 1;
    }
    let mut ts = (to_start as isize + last_common) as usize;
    if !out.is_empty() {
        return format!("{out}{}", text(&to_u[ts.min(to_end)..to_end]));
    }
    if to_u.get(ts) == Some(&bs) {
        ts += 1;
    }
    text(&to_u[ts.min(to_end)..to_end])
}
