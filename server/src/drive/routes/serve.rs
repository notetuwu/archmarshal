// A drive's files sent: the file itself (with Range requests, never as a page), its preview and its thumbnail.
use super::{Ctx, ok};
use crate::base::*;
use crate::drive::pictures::Whose;
use crate::drive::preview::preview;
use crate::drive::safe::{ext_name, resolve_parts, segments};
use crate::drive::send::send_file;
use crate::drive::thumb::thumbnail;
use crate::store;

fn type_of(ext: &str) -> &'static str {
    match ext {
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
        _ => "application/octet-stream",
    }
}

/// The headers a file is sent with. Pictures and the like show as themselves; anything that could run as a page (HTML,
/// SVG's scripts) is sent as plain text or a download, never as a page of Archmarshal's address.
pub fn file_headers(ext: &str, download: Option<String>) -> Vec<(&'static str, String)> {
    let disposition = match download.filter(|d| !d.is_empty()) {
        Some(d) => format!("attachment; filename*=UTF-8''{}", js::encode(&d)),
        None => "inline".into(),
    };
    let mut h = vec![
        ("Content-Type", type_of(ext).to_string()),
        ("Cache-Control", "no-store".into()),
        ("X-Content-Type-Options", "nosniff".into()),
    ];
    // (A file is never a page here: no scripts run from it, whatever it holds. A PDF goes without: the browser's PDF
    // viewer refuses a sandboxed one, and a PDF runs no page script anyway.)
    if ext != ".pdf" {
        let csp = "sandbox; default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'";
        h.push(("Content-Security-Policy", csp.into()));
    }
    h.push(("Content-Disposition", disposition));
    h
}
/// A file of a drive, with Range requests (a video can be seeked) and an optional download name.
async fn serve_file(req: &Rc<Req>, file: &str, download: Option<String>) -> Reply {
    let h = file_headers(&ext_name(file).to_lowercase(), download);
    let h: Vec<(&str, &str)> = h.iter().map(|(k, v)| (*k, v.as_str())).collect();
    send_file(req, file, &h, true).await
}

fn path_of(c: &Ctx<'_>, root: &str) -> Res<String> {
    let rel = c.req.query("path").map_or(Value::Null, Value::String);
    resolve_parts(root, &segments(&rel)?)
}

/// The file, its preview and its thumbnail. None when the request isn't one of these.
pub async fn routes(c: &Ctx<'_>) -> Res<Option<Reply>> {
    let r = match (c.m, c.route) {
        ("GET" | "HEAD", "/file") => {
            let file = path_of(c, &c.drive()?.path)?;
            Some(serve_file(c.req, &file, c.req.query("download")).await)
        }
        ("GET", "/preview") => {
            let file = path_of(c, &c.drive()?.path)?;
            if !std::fs::metadata(&file).is_ok_and(|m| m.is_file()) {
                return Err(fail!(404; "No such file."));
            }
            ok(&preview(&file).await?)?
        }
        ("GET", "/thumb") => {
            let cache = files::text(store::data().join("drive-thumbs"));
            let full = c.req.q("full") == "1";
            let hit = thumbnail(&c.drive()?.path, &cache, &c.req.q("path"), full, Whose::Owner).await?;
            let Some(hit) = hit else { return Err(fail!(404; "No thumbnail.")) };
            let h = [("Content-Type", "image/jpeg"), ("Cache-Control", "private, max-age=604800")];
            Some(send_file(c.req, &hit, &h, false).await)
        }
        _ => None,
    };
    Ok(r)
}
