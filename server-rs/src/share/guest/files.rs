// The files guests are sent: the built guest page and its assets, the types files are sent as, and the rules a browser
// keeps them to (Content-Security-Policy). Archmarshal's side opens them (desk/sent.rs); the front only names them.
use crate::base::*;
use std::path::PathBuf;

pub fn type_of(ext: &str) -> Option<&'static str> {
    Some(match ext {
        ".jpg" | ".jpeg" => "image/jpeg",
        ".png" => "image/png",
        ".gif" => "image/gif",
        ".webp" => "image/webp",
        ".avif" => "image/avif",
        ".bmp" => "image/bmp",
        ".svg" => "image/svg+xml",
        ".pdf" => "application/pdf",
        ".mp4" | ".m4v" => "video/mp4",
        ".webm" => "video/webm",
        ".mov" => "video/quicktime",
        ".mkv" => "video/x-matroska",
        ".mp3" => "audio/mpeg",
        ".wav" => "audio/wav",
        ".ogg" => "audio/ogg",
        ".m4a" => "audio/mp4",
        ".txt" | ".md" | ".json" | ".csv" => "text/plain; charset=utf-8",
        _ => return None,
    })
}
/// path.extname, lower-cased.
pub fn ext_of(p: &str) -> String {
    let name = p.rsplit(['/', '\\']).next().unwrap_or("");
    match name.rfind('.') {
        Some(i) if i > 0 => name[i..].to_lowercase(),
        _ => String::new(),
    }
}
pub fn dist() -> PathBuf {
    match std::env::var("PORTAL_DIST") {
        Ok(d) if !d.is_empty() => files::resolve(d),
        _ => std::env::current_dir().unwrap_or_default().join("dist"),
    }
}
fn static_type(ext: &str) -> &'static str {
    match ext {
        ".js" => "text/javascript; charset=utf-8",
        ".css" => "text/css; charset=utf-8",
        ".svg" => "image/svg+xml",
        ".png" => "image/png",
        ".woff2" => "font/woff2",
        ".woff" => "font/woff",
        ".ttf" => "font/ttf",
        ".json" => "application/json",
        ".webmanifest" => "application/manifest+json",
        ".wasm" => "application/wasm",
        _ => "application/octet-stream",
    }
}
/// A file of the built page (dist/assets, the mark, the icons): only plain files under dist, never anything else. Its
/// path and headers.
pub fn static_file(p: &str) -> Option<(PathBuf, Vec<(String, String)>)> {
    let ok = re!(r"^/(assets/[\w@-][\w.@-]*|icons/[\w-][\w.-]*|archmarshal-mark\.svg|logo\.svg)$").is_match(p);
    if !ok || p.contains("..") {
        return None;
    }
    let file = dist().join(&p[1..]);
    let cache = if p.starts_with("/assets/") { "public, max-age=31536000, immutable" } else { "public, max-age=3600" };
    let headers = vec![("Content-Type".into(), static_type(&ext_of(p)).into()), ("Cache-Control".into(), cache.into())];
    Some((file, headers))
}

/// What a file served to a guest may do in the browser: nothing — no scripts, nothing fetched but its own pictures
/// and sound, framed only by the guest's own page. (A PDF gets only the framing rule: the browser's PDF viewer
/// doesn't run under a sandbox.)
pub const FILE_CSP: &str = "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'";
/// The guest's page: only its own scripts (the built page has no inline ones), its own requests, frames of its own
/// files (a PDF), and never framed by anyone.
pub const PAGE_CSP: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
