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

pub(super) fn resolve_win(parts: &[&str]) -> String {
    let bs = b'\\' as u16;
    let (mut device, mut tail, mut absolute): (U, U, bool) = (Vec::new(), Vec::new(), false);
    let mut i = parts.len() as isize - 1;
    while i >= -1 {
        let path: U = if i >= 0 {
            let p = parts[i as usize];
            if p.is_empty() {
                i -= 1;
                continue;
            }
            units(p)
        } else if device.is_empty() {
            let c = cwd();
            if parts.is_empty() || (parts.len() == 1 && (parts[0].is_empty() || parts[0] == ".")) {
                if c.starts_with(['/', '\\']) {
                    return c;
                }
            }
            units(&c)
        } else {
            let d = text(&device);
            let p = std::env::var(format!("={d}")).ok().filter(|s| !s.is_empty()).unwrap_or_else(cwd);
            let pu = units(&p);
            if lower(&pu[..pu.len().min(2)]) != d.to_lowercase() && at(&pu, 2) == bs {
                units(&format!("{d}\\"))
            } else {
                pu
            }
        };
        let len = path.len();
        let (mut root_end, mut dev, mut is_abs): (usize, U, bool) = (0, Vec::new(), false);
        let code = at(&path, 0);
        if len == 1 {
            if sep(code) {
                root_end = 1;
                is_abs = true;
            }
        } else if sep(code) {
            is_abs = true;
            if sep(at(&path, 1)) {
                let mut j = 2;
                let mut last = j;
                while j < len && !sep(path[j]) {
                    j += 1;
                }
                if j < len && j != last {
                    let first = path[last..j].to_vec();
                    last = j;
                    while j < len && sep(path[j]) {
                        j += 1;
                    }
                    if j < len && j != last {
                        last = j;
                        while j < len && !sep(path[j]) {
                            j += 1;
                        }
                        if j == len || j != last {
                            let f = text(&first);
                            if f != "." && f != "?" {
                                dev = units(&format!("\\\\{f}\\{}", text(&path[last..j])));
                                root_end = j;
                            } else {
                                dev = units(&format!("\\\\{f}"));
                                root_end = 4;
                            }
                        }
                    }
                }
            } else {
                root_end = 1;
            }
        } else if drive(code) && at(&path, 1) == b':' as u16 {
            dev = path[..2].to_vec();
            root_end = 2;
            if len > 2 && sep(path[2]) {
                is_abs = true;
                root_end = 3;
            }
        }
        if !dev.is_empty() {
            if !device.is_empty() {
                if lower(&dev) != lower(&device) {
                    i -= 1;
                    continue;
                }
            } else {
                device = dev;
            }
        }
        if absolute {
            if !device.is_empty() {
                break;
            }
        } else {
            let mut t = path[root_end.min(len)..].to_vec();
            t.push(bs);
            t.extend_from_slice(&tail);
            tail = t;
            absolute = is_abs;
            if is_abs && !device.is_empty() {
                break;
            }
        }
        i -= 1;
    }
    let tail = normalize(&tail, !absolute, bs);
    if absolute {
        format!("{}\\{}", text(&device), text(&tail))
    } else {
        let s = format!("{}{}", text(&device), text(&tail));
        if s.is_empty() { ".".into() } else { s }
    }
}

mod names;
mod relative;
pub use names::{basename, dirname, is_absolute};
pub use relative::relative;
