// Sending a file of the disk as an answer, for Drive (routes/), the maps and the share server. The file is opened
// before anything is answered, so one that can't be read (locked, not allowed, gone) is a plain refusal; and it is
// closed however the answer ends. It's read in pieces of 256 KB, a few at a time ahead of what's sent.
use crate::base::reply::{json, pipe, whole};
use crate::base::*;
use bytes::Bytes;
use futures_util::stream;
use std::io::SeekFrom;
use tokio::io::{AsyncReadExt, AsyncSeekExt};

const PIECE: usize = 256 << 10;

/// Answers with `file`: whole, or with `ranges` the part asked for (a video that's seeked), and only the head for
/// HEAD. When it isn't there or can't be read, the answer is that refusal ({ error }, with its status).
pub async fn send_file(req: &Rc<Req>, file: &str, headers: &[(&str, &str)], ranges: bool) -> Reply {
    match try_send_file(req, file, headers, ranges).await {
        Ok(r) => r,
        Err(e) => json(e.status.unwrap_or(500), &json!({ "error": e.message })),
    }
}

/// The same, with the refusal as an error (a status of 404, 400 or 403), for whoever answers it in words of its own.
pub async fn try_send_file(req: &Rc<Req>, file: &str, headers: &[(&str, &str)], ranges: bool) -> Res<Reply> {
    let mut fh = match tokio::fs::File::open(file).await {
        Ok(f) => f,
        Err(e) => {
            let (status, why) = match err::code(&e) {
                "ENOENT" | "ENOTDIR" => (404, "That file isn't there."),
                "EISDIR" => (400, "That isn't a file."),
                _ if std::path::Path::new(file).is_dir() => (400, "That isn't a file."),
                _ => (403, "That file can't be read right now."),
            };
            return Err(Fail::new(why).status(status));
        }
    };
    let st = fh.metadata().await.map_err(|_| Fail::new("That file can't be read right now.").status(403))?;
    if !st.is_file() {
        return Err(Fail::new("That isn't a file.").status(400));
    }
    let size = st.len();
    let (mut start, mut end, mut status) = (0u64, size as i64 - 1, 200u16);
    let range = req.header("range").to_string();
    let m = if ranges { re!(r"^bytes=(\d*)-(\d*)$").captures(&range) } else { None };
    if let Some(m) = m.filter(|m| !m[1].is_empty() || !m[2].is_empty()) {
        let num = |s: &str| s.parse::<f64>().unwrap_or(f64::INFINITY);
        let s = if !m[1].is_empty() { num(&m[1]) } else { (size as f64 - num(&m[2])).max(0.0) };
        if !m[1].is_empty() && !m[2].is_empty() {
            end = num(&m[2]).min(size as f64 - 1.0) as i64;
        }
        if s > end as f64 {
            return Ok(whole(416, &[("Content-Range", &format!("bytes */{size}"))], ""));
        }
        start = s as u64;
        status = 206;
    }
    let length = (end + 1 - start as i64).max(0) as u64;
    let mut head: Vec<(String, String)> = headers.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
    if ranges {
        head.push(("Accept-Ranges".into(), "bytes".into()));
    }
    if status == 206 {
        head.push(("Content-Range".into(), format!("bytes {start}-{end}/{size}")));
    }
    head.push(("Content-Length".into(), length.to_string()));
    let h: Vec<(&str, &str)> = head.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
    if req.method() == "HEAD" || end < start as i64 {
        let mut r = whole(status, &h, "");
        // (The length of what a GET would send, though nothing is.)
        reply::set(&mut r, "Content-Length", &length.to_string());
        return Ok(r);
    }
    fh.seek(SeekFrom::Start(start)).await?;
    let pieces = stream::unfold((fh, length), |(mut fh, left)| async move {
        if left == 0 {
            return None;
        }
        let mut buf = vec![0u8; PIECE.min(left as usize)];
        match fh.read(&mut buf).await {
            Ok(0) => None,
            Ok(n) => {
                buf.truncate(n);
                Some((Ok(Bytes::from(buf)), (fh, left - n as u64)))
            }
            Err(e) => Some((Err(Fail::from(e)), (fh, 0))),
        }
    });
    Ok(pipe(status, &h, Some(length), pieces))
}
