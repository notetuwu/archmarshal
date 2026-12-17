// Addresses: whether one is this computer's own, whether a word is one, and a file: address as a path.
use crate::base::js;

const WIN: bool = cfg!(windows);

/// Whether an address is this computer's own.
pub fn is_local_url(url: &str) -> bool {
    let full = if is_url(url) { url.to_string() } else { format!("http://{url}") };
    let Ok(u) = url::Url::parse(&full) else { return false };
    if !u.username().is_empty() || u.password().is_some_and(|p| !p.is_empty()) {
        return false;
    }
    let h = u.host_str().unwrap_or("").to_lowercase();
    let h = h.strip_prefix('[').unwrap_or(&h);
    let h = h.strip_suffix(']').unwrap_or(h);
    h == "localhost"
        || h.ends_with(".localhost")
        || crate::re!(r"^127(\.\d{1,3}){3}$").is_match(h)
        || h == "::1"
        || h == "0.0.0.0"
}
pub(super) fn is_url(t: &str) -> bool {
    crate::re!(r"(?i)^[a-z][a-z0-9+.-]*://").is_match(&crate::code::policy::ci(t))
}

/// url.fileURLToPath (None where it throws).
pub(super) fn file_url_to_path(t: &str) -> Option<String> {
    let u = url::Url::parse(t).ok()?;
    let host = u.host_str().unwrap_or("");
    // (WHATWG reads a drive written "C|" as "C:".)
    let mut path = u.path().to_string();
    let b = path.as_bytes();
    if b.len() >= 3
        && b[0] == b'/'
        && b[1].is_ascii_alphabetic()
        && b[2] == b'|'
        && matches!(b.get(3), None | Some(b'/'))
    {
        path.replace_range(2..3, ":");
    }
    let path = path.as_str();
    if WIN {
        let b = path.as_bytes();
        for n in 0..b.len() {
            if b[n] == b'%' {
                let third = b.get(n + 2).map_or(0, |c| c | 0x20);
                if (b.get(n + 1) == Some(&b'2') && third == b'f') || (b.get(n + 1) == Some(&b'5') && third == b'c') {
                    return None;
                }
            }
        }
        let path = js::decode(&path.replace('/', "\\"))?;
        if !host.is_empty() {
            return Some(format!("\\\\{host}{path}"));
        }
        let mut c = path.chars().skip(1);
        let letter = c.next().map_or(0, |l| l as u32 | 0x20);
        if !(b'a' as u32..=b'z' as u32).contains(&letter) || c.next() != Some(':') {
            return None;
        }
        Some(path[1..].to_string())
    } else {
        if !host.is_empty() {
            return None;
        }
        if crate::re!(r"(?i)%2f").is_match(&crate::code::policy::ci(path)) {
            return None;
        }
        js::decode(path)
    }
}
