// Node's path.dirname, path.basename (without a suffix) and path.isAbsolute, both flavours, unit by unit.
use super::{WIN, at, drive, sep, text, units};

/// path.isAbsolute(p)
pub fn is_absolute(p: &str) -> bool {
    let u = units(p);
    if !WIN {
        return u.first() == Some(&(b'/' as u16));
    }
    if u.is_empty() {
        return false;
    }
    sep(u[0]) || (u.len() > 2 && drive(u[0]) && u[1] == b':' as u16 && sep(u[2]))
}

/// path.dirname(p)
pub fn dirname(p: &str) -> String {
    let u = units(p);
    let len = u.len();
    if len == 0 {
        return ".".into();
    }
    if !WIN {
        let has_root = u[0] == b'/' as u16;
        let (mut end, mut matched) = (None, true);
        for i in (1..len).rev() {
            if u[i] == b'/' as u16 {
                if !matched {
                    end = Some(i);
                    break;
                }
            } else {
                matched = false;
            }
        }
        return match end {
            None => if has_root { "/" } else { "." }.into(),
            Some(1) if has_root => "//".into(),
            Some(e) => text(&u[..e]),
        };
    }
    let (mut root_end, mut offset): (isize, usize) = (-1, 0);
    let code = u[0];
    if len == 1 {
        return if sep(code) { p.into() } else { ".".into() };
    }
    if sep(code) {
        root_end = 1;
        offset = 1;
        if sep(u[1]) {
            let mut j = 2;
            let mut last = j;
            while j < len && !sep(u[j]) {
                j += 1;
            }
            if j < len && j != last {
                last = j;
                while j < len && sep(u[j]) {
                    j += 1;
                }
                if j < len && j != last {
                    last = j;
                    while j < len && !sep(u[j]) {
                        j += 1;
                    }
                    if j == len {
                        return p.into();
                    }
                    if j != last {
                        root_end = j as isize + 1;
                        offset = j + 1;
                    }
                }
            }
        }
    } else if drive(code) && at(&u, 1) == b':' as u16 {
        root_end = if len > 2 && sep(u[2]) { 3 } else { 2 };
        offset = root_end as usize;
    }
    let (mut end, mut matched): (isize, bool) = (-1, true);
    let mut i = len as isize - 1;
    while i >= offset as isize {
        if sep(u[i as usize]) {
            if !matched {
                end = i;
                break;
            }
        } else {
            matched = false;
        }
        i -= 1;
    }
    if end == -1 {
        if root_end == -1 {
            return ".".into();
        }
        end = root_end;
    }
    text(&u[..(end as usize).min(len)])
}

/// path.basename(p)
pub fn basename(p: &str) -> String {
    let u = units(p);
    let mut start = 0;
    if WIN && u.len() >= 2 && drive(u[0]) && u[1] == b':' as u16 {
        start = 2;
    }
    let (mut end, mut matched): (Option<usize>, bool) = (None, true);
    let mut i = u.len();
    while i > start {
        i -= 1;
        if sep(u[i]) {
            if !matched {
                start = i + 1;
                break;
            }
        } else if end.is_none() {
            matched = false;
            end = Some(i + 1);
        }
    }
    match end {
        None => String::new(),
        Some(e) => text(&u[start..e]),
    }
}
