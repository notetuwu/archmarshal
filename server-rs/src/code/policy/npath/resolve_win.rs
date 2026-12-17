// path.win32.resolve: a drive, a UNC share or the current folder of a drive, as Node works them out.
use super::*;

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
