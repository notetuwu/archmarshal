// Node's path module as the policy uses it (resolve, relative, dirname, basename, isAbsolute), the system's own
// flavour, worked out on the text alone, unit by unit as Node does (std's paths ask the system, and read names
// otherwise: trailing dots, devices).

pub(super) type U = Vec<u16>;
pub(super) const WIN: bool = cfg!(windows);

pub(super) fn units(s: &str) -> U {
    s.encode_utf16().collect()
}
pub(super) fn text(u: &[u16]) -> String {
    String::from_utf16_lossy(u)
}
pub(super) fn sep(c: u16) -> bool {
    c == b'/' as u16 || (WIN && c == b'\\' as u16)
}
pub(super) fn drive(c: u16) -> bool {
    (b'A' as u16..=b'Z' as u16).contains(&c) || (b'a' as u16..=b'z' as u16).contains(&c)
}
pub(super) fn at(u: &[u16], i: usize) -> u16 {
    u.get(i).copied().unwrap_or(0)
}

/// Node's normalizeString.
fn normalize(path: &[u16], above_root: bool, separator: u16) -> U {
    let mut res: U = Vec::new();
    let (mut last_len, mut last_slash, mut dots, mut code) = (0isize, -1isize, 0i32, 0u16);
    let dot = b'.' as u16;
    let mut i = 0usize;
    while i <= path.len() {
        if i < path.len() {
            code = path[i];
        } else if sep(code) {
            break;
        } else {
            code = b'/' as u16;
        }
        if sep(code) {
            if last_slash == i as isize - 1 || dots == 1 {
            } else if dots == 2 {
                let n = res.len();
                if n < 2 || last_len != 2 || res[n - 1] != dot || res[n - 2] != dot {
                    if n > 2 {
                        let idx = n as isize - last_len - 1;
                        if idx == -1 {
                            res.clear();
                            last_len = 0;
                        } else {
                            res.truncate(idx.max(0) as usize);
                            let li = res.iter().rposition(|&c| c == separator).map_or(-1, |p| p as isize);
                            last_len = res.len() as isize - 1 - li;
                        }
                        last_slash = i as isize;
                        dots = 0;
                        i += 1;
                        continue;
                    } else if n != 0 {
                        res.clear();
                        last_len = 0;
                        last_slash = i as isize;
                        dots = 0;
                        i += 1;
                        continue;
                    }
                }
                if above_root {
                    if !res.is_empty() {
                        res.push(separator);
                    }
                    res.extend([dot, dot]);
                    last_len = 2;
                }
            } else {
                let part = &path[(last_slash + 1) as usize..i];
                if !res.is_empty() {
                    res.push(separator);
                }
                res.extend_from_slice(part);
                last_len = i as isize - last_slash - 1;
            }
            last_slash = i as isize;
            dots = 0;
        } else if code == dot && dots != -1 {
            dots += 1;
        } else {
            dots = -1;
        }
        i += 1;
    }
    res
}

fn cwd() -> String {
    std::env::current_dir().map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|_| "/".into())
}

/// path.resolve(...parts)
pub fn resolve(parts: &[&str]) -> String {
    if WIN { resolve_win(parts) } else { resolve_posix(parts) }
}

pub(super) fn resolve_posix(parts: &[&str]) -> String {
    let mut path: U = Vec::new();
    let mut absolute = false;
    for p in parts.iter().rev() {
        if p.is_empty() {
            continue;
        }
        let mut u = units(p);
        u.push(b'/' as u16);
        u.extend_from_slice(&path);
        path = u;
        absolute = p.starts_with('/');
        if absolute {
            break;
        }
    }
    if !absolute {
        let c = cwd();
        let mut u = units(&c);
        u.push(b'/' as u16);
        u.extend_from_slice(&path);
        path = u;
        absolute = c.starts_with('/');
    }
    let n = normalize(&path, !absolute, b'/' as u16);
    if absolute {
        format!("/{}", text(&n))
    } else if n.is_empty() {
        ".".into()
    } else {
        text(&n)
    }
}

pub(super) fn lower(u: &[u16]) -> String {
    text(u).to_lowercase()
}

mod names;
mod relative;
mod resolve_win;
pub use names::{basename, dirname, is_absolute};
pub use relative::relative;
use resolve_win::resolve_win;
