// Serving the built page from dist/ (`--prod`): PORTAL_DIST, or dist/ in the working folder.
use crate::base::reply::{self, Reply};
use crate::base::{Res, files, js};
use std::path::{Path, PathBuf};

fn mime(file: &Path) -> &'static str {
    match file.extension().and_then(|e| e.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" => "text/javascript",
        "css" => "text/css",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "json" => "application/json",
        "woff2" => "font/woff2",
        _ => "application/octet-stream",
    }
}
fn dist() -> PathBuf {
    // (PORTAL_DIST: another built page than ./dist, for trying a build beside the one in use.)
    match std::env::var_os("PORTAL_DIST").filter(|d| !d.is_empty()) {
        Some(d) => files::resolve(d),
        None => files::resolve("dist"),
    }
}

/// The file the path names in the built page, else its index.html. An error: the path can't be decoded.
pub async fn serve_built(pathname: &str) -> Res<Reply> {
    let dist = dist();
    let decoded = js::decode(pathname).ok_or_else(|| crate::base::Fail::new("URI malformed"))?;
    let mut file = files::resolve(dist.join(decoded.trim_start_matches(['/', '\\'])));
    // (Inside dist by its parts: a sibling folder whose name starts the same, "dist-old", is outside.)
    if !file.starts_with(&dist) || !file.exists() || file.is_dir() {
        file = dist.join("index.html");
    }
    let Ok(f) = tokio::fs::File::open(&file).await else {
        return Ok(reply::whole(404, &[], "No built page: run \"npm run build\" first, or use \"npm run dev\"."));
    };
    let size = f.metadata().await.ok().map(|m| m.len());
    let mut headers = vec![
        ("content-type", mime(&file)),
        // No other website may show Archmarshal inside its own page, where a click meant for that page would land here.
        ("x-frame-options", "SAMEORIGIN"),
        ("content-security-policy", "frame-ancestors 'self'"),
    ];
    if pathname.starts_with("/assets/") {
        headers.push(("cache-control", "public, max-age=31536000, immutable"));
    }
    let body = futures_util::StreamExt::map(tokio_util::io::ReaderStream::new(f), |b| b.map_err(Into::into));
    Ok(reply::pipe(200, &headers, size, body))
}
