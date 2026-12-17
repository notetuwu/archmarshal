// Getting big files over HTTP for Settings → Map data: a download goes on where a partial one stopped (a `.part` file
// beside it, asked for the rest with Range), keeps to the speed limit, and is checked against an MD5 when the source
// publishes one. Files of 100 GB and more: nothing is held in memory, and a break-off is just a pause, as the next try
// asks for the rest.
//
// The speed limit is one budget for everything map data downloads in the background (a whole file, or the height
// map's tiles of an area saved for offline), read for every piece so a change applies at once.
use super::disks::space_of;
use crate::base::*;
use std::cell::Cell;
use std::path::Path;
use std::sync::LazyLock;
use tokio::io::AsyncWriteExt;

pub const AGENT: &str = "Archmarshal map data";
static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    client::base().user_agent(AGENT).no_gzip().no_brotli().no_deflate().build().expect("an HTTP client")
});
static MANUAL: LazyLock<reqwest::Client> = LazyLock::new(|| {
    let b = client::base().user_agent(AGENT).no_gzip().no_brotli().no_deflate();
    b.redirect(reqwest::redirect::Policy::none()).build().expect("an HTTP client")
});
/// The client map data asks with: its own name, and bytes as they are (ranges of big files).
pub fn client() -> &'static reqwest::Client {
    &CLIENT
}
/// The same, following no redirect.
pub fn manual() -> &'static reqwest::Client {
    &MANUAL
}
/// new URL(url).host
pub fn host_of(url: &str) -> String {
    url::Url::parse(url).ok().map_or_else(String::new, |u| match (u.host_str(), u.port()) {
        (Some(h), Some(p)) => format!("{h}:{p}"),
        (Some(h), None) => h.to_string(),
        _ => String::new(),
    })
}
pub fn base_name(p: &str) -> String {
    Path::new(p).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

#[derive(Clone, Copy, Debug, Default)]
pub struct Got {
    pub done: i64,
    pub total: i64,
    pub rate: f64,
}

/// Room map data always leaves free on its drive.
const KEEP_FREE: f64 = 10e9;
/// An error when `bytes` more wouldn't leave that. (A drive that can't say how much is free: no check.)
pub fn room_for(folder: &str, bytes: f64) -> Res {
    let at = if Path::new(folder).exists() { folder.to_string() } else { root_of(folder) };
    let free = space_of(Some(&at)).0.map_or(f64::INFINITY, |n| n as f64);
    if free - bytes < KEEP_FREE {
        bail!(
            "Not enough room on the drive: it needs {} GB, {} GB are free.",
            js::num(((bytes + KEEP_FREE) / 1e9).ceil()),
            js::num((free / 1e9).floor())
        );
    }
    Ok(())
}
fn root_of(p: &str) -> String {
    let p = files::resolve(p);
    p.ancestors().last().map(files::text).unwrap_or_default()
}
/// What came isn't what it should be. Trying again soon would only download it all again: "Damaged" says to wait longer.
pub fn damaged(message: String) -> Fail {
    Fail::kind("Damaged", message)
}
pub fn cancelled() -> Fail {
    Fail::new("Cancelled")
}

thread_local! {
    /// The pace all background downloads share: when the next piece may come.
    static NEXT: Cell<f64> = const { Cell::new(0.0) };
}
/// Waits as long as the limit wants after `bytes` came (`limit`: bytes a second, 0: none).
pub async fn pace(bytes: f64, limit: f64) {
    if limit <= 0.0 {
        NEXT.set(0.0);
        return;
    }
    let now = js::now() as f64;
    let next = NEXT.get().max(now - 1000.0) + bytes / limit * 1000.0;
    NEXT.set(next);
    let wait = next - now;
    if wait > 0.0 {
        sleep(wait.ceil() as u64).await;
    }
}

/// The speed of what came lately: feed it pieces, ask it for bytes a second over the last few seconds.
#[derive(Default)]
pub struct Speed(std::collections::VecDeque<(i64, usize)>);
impl Speed {
    pub fn add(&mut self, n: usize) {
        self.0.push_back((js::now(), n));
    }
    pub fn rate(&mut self) -> f64 {
        let now = js::now();
        while self.0.front().is_some_and(|f| f.0 < now - 5000) {
            self.0.pop_front();
        }
        let span = ((now - self.0.front().map_or(now, |f| f.0)) as f64 / 1000.0).max(1.0);
        self.0.iter().map(|x| x.1 as f64).sum::<f64>() / span
    }
}

pub struct GetOpts<'a> {
    pub signal: &'a Signal,
    /// Bytes a second (0: none), asked for every piece.
    pub limit: &'a dyn Fn() -> f64,
    pub tell: &'a dyn Fn(Got),
    pub size: Option<i64>,
    pub md5: Option<String>,
    pub sha256: Option<String>,
}
const AGAIN: u64 = 256 << 20;
/// Gets `url` to `dest`. Done once the whole file is in place under its own name; an error when stopped, when the
/// server refuses, or when the file doesn't match its checksum.
pub async fn get_url(url: &str, dest: &str, o: GetOpts<'_>) -> Res {
    if let Some(d) = Path::new(dest).parent() {
        std::fs::create_dir_all(d)?;
    }
    let part = format!("{dest}.part");
    let mut have = std::fs::metadata(&part).map_or(0, |m| m.len());
    // (After a power cut the last of it may never have reached the disk, though the file is that long. Found only by
    // the checksum at the end, all of it would have to come again: so the end of a big one is always got anew.)
    if have > 4 * AGAIN {
        have -= AGAIN;
        std::fs::OpenOptions::new().write(true).open(&part)?.set_len(have)?;
    }
    let mut q = client().get(url);
    if have > 0 {
        q = q.header("range", format!("bytes={have}-"));
    }
    let mut r = client::send(q, o.signal).await?;
    let (status, host, name) = (r.status().as_u16(), host_of(url), base_name(dest));
    if status == 416 {
        have = std::fs::metadata(&part)?.len(); // (The part is whole already.)
    } else if !r.status().is_success() {
        bail!("{host} answered {status} for {name}.");
    }
    // (Asked for the rest and given the whole file: begun again.)
    if status == 200 && have > 0 {
        have = 0;
    }
    let head = |k: &str| r.headers().get(k).and_then(|v| v.to_str().ok()).map(str::to_string);
    let range =
        head("content-range").and_then(|c| re!(r"/(\d+)$").captures(&c).map(|m| m[1].parse::<i64>().unwrap_or(0)));
    let total = if status == 416 {
        have as i64
    } else if let Some(n) = range {
        n
    } else if let Some(l) = head("content-length") {
        have as i64 + l.trim().parse::<i64>().unwrap_or(0)
    } else {
        o.size.unwrap_or(0)
    };
    // (What the source publishes is what's taken: one that sends on and on would fill the drive.)
    let most = o.size.filter(|n| *n > 0).unwrap_or(total);
    if most == 0 {
        bail!("{host} doesn't say how big {name} is.");
    }
    let mut out = tokio::fs::OpenOptions::new();
    out.write(true).create(true);
    if have > 0 && status == 206 {
        out.append(true)
    } else {
        out.truncate(true)
    };
    let mut out = out.open(&part).await?;
    let (mut done, mut told, mut speed) = (have as i64, 0i64, Speed::default());
    let dir = Path::new(dest).parent().map(files::text).unwrap_or_default();
    let got: Res = async {
        if status == 416 {
            return Ok(());
        }
        while let Some(chunk) = o.signal.race(r.chunk()).await?? {
            if done + chunk.len() as i64 > most {
                return Err(damaged(format!("{name} is bigger than {host} says it is.")));
            }
            out.write_all(&chunk).await?;
            done += chunk.len() as i64;
            speed.add(chunk.len());
            pace(chunk.len() as f64, (o.limit)()).await;
            if js::now() - told > 500 {
                told = js::now();
                (o.tell)(Got { done, total, rate: speed.rate() });
                room_for(&dir, 0.0)?;
            }
            if o.signal.aborted() {
                return Err(cancelled());
            }
        }
        Ok(())
    }
    .await;
    let _ = out.flush().await;
    drop(out);
    if let Err(e) = got {
        if e.is("Damaged") {
            let _ = std::fs::remove_file(&part);
        }
        return Err(e);
    }
    if total > 0 && done < total {
        bail!(
            "The download of {name} broke off at {}%. It goes on from there.",
            js::num((done as f64 / total as f64 * 100.0).round())
        );
    }
    let want = o.sha256.map(|s| (true, s)).or(o.md5.map(|s| (false, s)));
    if let Some((sha, sum)) = want {
        (o.tell)(Got { done, total: if total > 0 { total } else { done }, rate: 0.0 });
        let got = hash_of(&part, sha, o.signal).await?;
        if got != sum.to_lowercase() {
            let _ = std::fs::remove_file(&part);
            return Err(damaged(format!(
                "{name} arrived damaged (its checksum doesn't match). It was removed, to be downloaded again."
            )));
        }
    }
    let _ = std::fs::remove_file(dest);
    std::fs::rename(&part, dest)?;
    (o.tell)(Got { done, total: if total > 0 { total } else { done }, rate: 0.0 });
    Ok(())
}

/// The MD5 (or SHA-256) of a file, read as a stream (100 GB takes a while on a hard drive: about 10 minutes).
pub async fn hash_of(file: &str, sha256: bool, signal: &Signal) -> Res<String> {
    use std::io::Read;
    let (file, signal) = (file.to_string(), signal.clone());
    heavy(move || -> Res<String> {
        let mut f = std::fs::File::open(file)?;
        let mut buf = vec![0u8; 4 << 20];
        let mut md5 = <md5::Md5 as md5::Digest>::new();
        let mut sha = <sha2::Sha256 as sha2::Digest>::new();
        loop {
            if signal.aborted() {
                return Err(cancelled());
            }
            let n = f.read(&mut buf)?;
            if n == 0 {
                break;
            }
            if sha256 { sha2::Digest::update(&mut sha, &buf[..n]) } else { md5::Digest::update(&mut md5, &buf[..n]) }
        }
        Ok(if sha256 { hex::encode(sha2::Digest::finalize(sha)) } else { hex::encode(md5::Digest::finalize(md5)) })
    })
    .await?
}
