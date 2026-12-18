// A file's version, for programs that keep files in step (a link for apps, applinks.rs): it changes whenever the file
// does. Made from what the disk says of it — which file it is (its number), its size and when it was last written, to the
// nanosecond — hashed, so it says nothing of the disk itself. Cheap: no file is read for it. A file replaced through
// PUT /api/drive/file is a new file (a new number), so its version changes even when size and time happen to match.
// Sent bare in JSON (`etag`) and quoted in the ETag header; If-Match takes either.
use super::store::ids::number;
use base64::Engine;
use sha2::{Digest, Sha256};

/// The version of the file at `full`, or None when it isn't a file there.
pub fn etag_at(full: &str) -> Option<String> {
    let m = std::fs::metadata(full).ok().filter(|m| m.is_file())?;
    let (dev, ino) = number(full, &m)?;
    let ns = m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos();
    let h = Sha256::digest(format!("{dev}:{ino}:{}:{ns}", m.len()).as_bytes());
    let mut s = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(h);
    s.truncate(27);
    Some(s)
}
/// An If-Match header's version (`"x"`, `W/"x"` or `x`); "" for none.
pub fn asked_etag(h: &str) -> String {
    let s = crate::base::js::trim(h);
    let s = s.strip_prefix("W/").unwrap_or(s);
    let s = match s.strip_prefix('"').and_then(|x| x.strip_suffix('"')) {
        Some(inner) => inner,
        None => s,
    };
    crate::base::js::cut(s, 100).to_string()
}
