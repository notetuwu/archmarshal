// One file of a Hugging Face repository got by Archmarshal itself: going on where a partial one stopped (a `.part` file
// beside it, asked for the rest with Range), and keeping to the speed limit, read for every piece.
use super::hf::{base, is_repo};
use crate::base::*;
use futures_util::StreamExt;
use std::io::Write;
use std::path::Path;

/// How far a download is: bytes here, in all, and a second.
#[derive(Clone, Copy, Debug, Default)]
pub struct Got {
    pub done: f64,
    pub total: f64,
    pub rate: f64,
}
/// Gets one file of a repository to `dest`, going on from `{dest}.part` when that is there. `limit()`: bytes a second
/// (0: none), asked for every piece. `tell` hears how far it is, about twice a second. Done once the whole file is in
/// place under its own name; fails when stopped (`signal`) or when the download fails.
pub async fn get_file(
    repo: &str,
    file: &str,
    dest: &Path,
    signal: &Signal,
    limit: &dyn Fn() -> f64,
    tell: &dyn Fn(Got),
) -> Res {
    if !is_repo(repo) || !re!(r"(?i)^[\w.-]+\.gguf$").is_match(file) {
        bail!("That isn't a file of a repository.");
    }
    if let Some(d) = dest.parent() {
        std::fs::create_dir_all(d)?;
    }
    let part = {
        let mut p = dest.as_os_str().to_owned();
        p.push(".part");
        std::path::PathBuf::from(p)
    };
    let mut have = std::fs::metadata(&part).map_or(0, |m| m.len());
    let url = format!("{}/{repo}/resolve/main/{}", base(), js::encode(file));
    let mut ask = client::http().get(&url).header("User-Agent", "archmarshal");
    if have > 0 {
        ask = ask.header("Range", format!("bytes={have}-"));
    }
    let r = client::send(ask, signal).await?;
    let status = r.status().as_u16();
    if status == 416 {
        have = std::fs::metadata(&part)?.len(); // (The part is whole already.)
    } else if !r.status().is_success() {
        bail!("Hugging Face answered {status} for {file}.");
    }
    // (Asked for the rest and given the whole file: begun again.)
    if status == 200 && have > 0 {
        have = 0;
    }
    let header = |k: &str| r.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    let range = re!(r"/(\d+)$").captures(&header("content-range")).map(|c| c[1].parse::<f64>().unwrap_or(0.0));
    let total = if status == 416 {
        have as f64
    } else if let Some(t) = range {
        t
    } else {
        have as f64 + header("content-length").parse::<f64>().unwrap_or(0.0)
    };
    let mut done = have as f64;
    if status != 416 {
        let mut out = std::fs::OpenOptions::new();
        if have > 0 && status == 206 {
            out.append(true).create(true)
        } else {
            out.write(true).create(true).truncate(true)
        };
        let mut out = std::io::BufWriter::with_capacity(256 << 10, out.open(&part)?);
        // The speed: bytes in the last few seconds. The pace: each piece waits until the limit allows it.
        let mut seen: Vec<(i64, f64)> = vec![];
        let (mut paced, mut told) = (js::now() as f64, 0);
        let mut body = r.bytes_stream();
        let result: Res = async {
            while let Some(chunk) = signal.race(body.next()).await? {
                let chunk = chunk?;
                out.write_all(&chunk)?;
                let n = chunk.len() as f64;
                done += n;
                seen.push((js::now(), n));
                let limit = limit();
                if limit > 0.0 {
                    paced = paced.max(js::now() as f64 - 1000.0) + n / limit * 1000.0;
                    let wait = paced - js::now() as f64;
                    if wait > 0.0 {
                        signal.race(sleep(wait as u64)).await?;
                    }
                }
                if js::now() - told > 500 {
                    told = js::now();
                    tell(Got { done, total, rate: rate(&mut seen) });
                }
                if signal.aborted() {
                    bail!("Cancelled");
                }
            }
            Ok(())
        }
        .await;
        out.flush()?;
        drop(out);
        result?;
    }
    if total > 0.0 && done < total {
        bail!(
            "The download of {file} broke off at {}%. Start it again to go on from there.",
            js::num((done / total * 100.0).round())
        );
    }
    std::fs::rename(&part, dest)?;
    tell(Got { done, total: if total > 0.0 { total } else { done }, rate: 0.0 });
    Ok(())
}
/// Bytes a second over the last five seconds.
fn rate(seen: &mut Vec<(i64, f64)>) -> f64 {
    let now = js::now();
    let old = seen.iter().take_while(|(at, _)| *at < now - 5000).count();
    seen.drain(..old);
    let span = ((now - seen.first().map_or(now, |s| s.0)) as f64 / 1000.0).max(1.0);
    seen.iter().map(|(_, n)| n).sum::<f64>() / span.max(1.0)
}
