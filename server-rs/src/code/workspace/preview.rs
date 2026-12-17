// Previews: a file's bytes sent as they are (a range of them too), and the folder served as a site at an address
// of its own.
use super::common::*;
use super::inside::at_top;
use super::mime::site_type;
use crate::base::*;
use crate::store;
use hmac::{Hmac, KeyInit, Mac};
use indexmap::IndexMap;
use std::cell::RefCell;
use std::path::Path;

const MAX_RAW: u64 = 50 * 1024 * 1024;

/// Sends a file's bytes (or the part a `Range` asks for, which is how a video is skipped through). `policy`: what the
/// browser may let it do when it's opened as a page of its own.
pub async fn send_file(req: &Req, full: &str, types: fn(&str) -> Option<&'static str>, policy: &str) -> Res<Reply> {
    let st = std::fs::metadata(full)?;
    if !st.is_file() {
        return Err(bad(400, "That's a folder, not a file."));
    }
    let size = st.len();
    if size > MAX_RAW {
        return Err(bad(413, "That file is too big to show here."));
    }
    let ext = Path::new(full).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let kind = types(&ext).unwrap_or("application/octet-stream");
    let mut head: Vec<(&str, String)> = vec![
        ("content-type", kind.into()),
        ("x-content-type-options", "nosniff".into()),
        ("cache-control", "no-store".into()),
        ("accept-ranges", "bytes".into()),
    ];
    // (A PDF is shown by the browser's own reader, which won't start in a sandbox; it can't run anything of this origin.)
    if kind != "application/pdf" {
        head.push(("content-security-policy", policy.into()));
    }
    // (A sandboxed preview has no origin of its own: its module scripts, fetch and fonts are only given to it with this.
    // It names the page's own "null" origin, so an ordinary web page elsewhere still can't read the files.)
    if req.head("origin") == Some("null") {
        head.push(("access-control-allow-origin", "null".into()));
    }
    let (mut start, mut end, mut status) = (0u64, size.saturating_sub(1), 200);
    let range = re!(r"^bytes=(\d*)-(\d*)$").captures(req.header("range"));
    if let Some(m) = range.filter(|m| (!m[1].is_empty() || !m[2].is_empty()) && size > 0) {
        let n = |s: &str| s.parse::<u64>().unwrap_or(u64::MAX);
        if !m[1].is_empty() {
            start = n(&m[1]);
            if !m[2].is_empty() {
                end = end.min(n(&m[2]));
            }
        } else {
            start = size.saturating_sub(n(&m[2]));
        }
        if start > end {
            let r = format!("bytes */{size}");
            return Ok(reply::whole(416, &[("content-range", &r)], ""));
        }
        status = 206;
        head.push(("content-range", format!("bytes {start}-{end}/{size}")));
    }
    let length = if size > 0 { end - start + 1 } else { 0 };
    head.push(("content-length", length.to_string()));
    let head: Vec<(&str, &str)> = head.iter().map(|(k, v)| (*k, v.as_str())).collect();
    if req.method() == "HEAD" || size == 0 {
        return Ok(reply::whole(status, &head, ""));
    }
    use tokio::io::{AsyncReadExt, AsyncSeekExt};
    let mut f = tokio::fs::File::open(full).await?;
    f.seek(std::io::SeekFrom::Start(start)).await?;
    let body =
        futures_util::StreamExt::map(tokio_util::io::ReaderStream::new(f.take(length)), |b| b.map_err(Into::into));
    Ok(reply::pipe(status, &head, Some(length), body))
}

thread_local! {
    /// Folders shown as a site (an HTML preview): a name nobody can guess → the folder. Only while the server runs.
    static SITES: RefCell<IndexMap<String, String>> = RefCell::default();
    static SITE_KEY: RefCell<Option<Vec<u8>>> = const { RefCell::new(None) };
}
/// POST /api/code/site: the address a folder's pages are served under. The name is made from the folder and a secret
/// of this computer's, so it stays the same when the server starts again (an open preview keeps working).
pub fn site(root: &str) -> Value {
    let key = SITE_KEY.with_borrow_mut(|k| {
        if k.is_none() {
            let file = store::data().join("code").join("site.key");
            *k = std::fs::read(&file).ok();
            if k.as_ref().is_none_or(|k| k.len() < 32) {
                let fresh = js::random(32);
                // (Not written: this run only.)
                let _ = std::fs::create_dir_all(file.parent().unwrap_or(Path::new(".")))
                    .and_then(|()| std::fs::write(&file, &fresh));
                *k = Some(fresh);
            }
        }
        k.clone().unwrap_or_default()
    });
    let mut mac = <Hmac<sha2::Sha256> as KeyInit>::new_from_slice(&key).expect("any key");
    mac.update(fold(root).as_bytes());
    let token = hex::encode(mac.finalize().into_bytes())[..32].to_string();
    SITES.with_borrow_mut(|s| {
        if !s.contains_key(&token) && s.len() >= 64 {
            s.shift_remove_index(0);
        }
        s.insert(token.clone(), root.to_string());
    });
    json!({ "base": format!("/api/code/site/{token}/") })
}

/// GET /api/code/site/<token>/<path>: a file of that folder (a folder's index.html). The page may run scripts but is
/// kept in a sandbox: an origin of its own, so it can't read anything of Archmarshal's.
pub async fn site_file(rest: &str, req: &Req) -> Res<Reply> {
    let (token, path) = match rest.split_once('/') {
        Some((t, p)) => (t, Some(p)),
        None => (rest, None),
    };
    let root = SITES.with_borrow(|s| s.get(token).cloned()).filter(|r| is_dir(r));
    let Some(root) = root else { return Err(bad(404, "This preview isn't there anymore. Open it again.")) };
    let Some(rel) = js::decode(path.unwrap_or("")) else { return Err(bad(400, "Say which path.")) };
    // (An absolute path, or one with a drive, is never a page of the site.)
    if is_absolute(&rel) || re!(r"^[a-zA-Z]:").is_match(&rel) {
        return Err(bad(400, "That path is outside the folder."));
    }
    let f = at_top(&root, Some(&rel))?;
    let mut full = f.full.clone();
    if is_dir(&full) {
        // (Without the slash at its end, the page's own links would be read against the folder above.)
        if path.is_none() || (!rel.is_empty() && !rel.ends_with('/')) {
            let to = if f.rel.is_empty() {
                String::new()
            } else {
                format!("{}/", f.rel.split('/').map(js::encode).collect::<Vec<_>>().join("/"))
            };
            let location = format!("/api/code/site/{token}/{to}");
            return Ok(reply::whole(302, &[("location", &location), ("cache-control", "no-store")], ""));
        }
        full = files::text(Path::new(&full).join("index.html"));
    }
    if !Path::new(&full).exists() {
        return Err(bad(404, "There's no such page in this folder."));
    }
    send_file(req, &full, site_type, "sandbox allow-scripts allow-forms allow-popups").await
}
