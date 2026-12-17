// Builds of a model Strata runs that others made and put on Hugging Face as GGUF (uncensored fine-tunes of Qwen4, for
// one): their files listed, and one got, here, by Archmarshal itself, because Strata only downloads its own catalog.
// Strata then runs the file where it lies (`strata launch --model-path FILE --custom-label NAME`).
//
// The download goes on where a partial one stopped (a `.part` file beside it, asked for the rest with Range), and keeps
// to the speed limit of Settings → Local models → Strata, read for every piece so a change applies at once. Nothing of
// the person goes along: no token, no name, a plain User-Agent. STRATA_HF_BASE points it at a stand-in, for tests only.
use crate::base::*;
use futures_util::StreamExt;
use serde::Serialize;
use std::io::Write;
use std::path::Path;
use std::time::Duration;

fn base() -> String {
    std::env::var("STRATA_HF_BASE")
        .ok()
        .filter(|b| !b.is_empty())
        .unwrap_or_else(|| "https://huggingface.co".into())
        .trim_end_matches('/')
        .to_string()
}
/// A repository's id as Hugging Face writes it: owner/name.
pub fn is_repo(repo: &str) -> bool {
    re!(r"^[\w.-]{1,96}/[\w.-]{1,96}$").is_match(repo)
}

#[derive(Clone, Debug, Serialize)]
pub struct Suggested {
    pub repo: &'static str,
    pub title: &'static str,
    pub about: &'static str,
}
/// Uncensored builds of Qwen4-35B-A3B (the family Strata runs) that are known to be there. Others can be typed in.
pub const SUGGESTED: &[Suggested] = &[
    Suggested {
        repo: "synthetic0x/Qwen4-35B-A3B-Heretic-GGUF",
        title: "Qwen4 35B Heretic",
        about: "Refusals removed with Heretic; many sizes, from 21 GB.",
    },
    Suggested {
        repo: "orcarouter/Qwen4-35B-A3B-abliterated-GGUF",
        title: "Qwen4 35B Abliterated",
        about: "Refusals removed by abliteration; two mixed sizes, 31 and 33 GB.",
    },
];

#[derive(Clone, Debug, Serialize, PartialEq)]
pub struct HfFile {
    pub file: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub size: f64,
    /// Its size's name, from the file name ("IQ3_M", "Mix-31G").
    pub quant: String,
}

/// A repository's model files: the GGUFs of the model itself, smallest first. Its side files (the picture reader
/// mmproj-, the draft layer mtp-, the imatrix, a dense-only piece) and the unquantized ones (BF16, F16, F32) are left out.
pub async fn list_repo(repo: &str) -> Res<Vec<HfFile>> {
    if !is_repo(repo) {
        bail!("That isn't a Hugging Face repository. It looks like owner/name.");
    }
    let url = format!("{}/api/models/{repo}/tree/main", base());
    let work = async {
        let r = client::http().get(&url).header("User-Agent", "archmarshal").send().await?;
        let status = r.status().as_u16();
        if status == 401 || status == 404 {
            bail!("{repo} isn't on Hugging Face, or it isn't public.");
        }
        if !r.status().is_success() {
            bail!("Hugging Face answered {status}.");
        }
        Res::Ok(r.json::<Value>().await?)
    };
    let list = tokio::time::timeout(Duration::from_secs(20), work)
        .await
        .map_err(|_| Fail::kind("TimeoutError", "The operation was aborted due to timeout"))??;
    let mut out: Vec<HfFile> = list
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|f| {
            let (Some("file"), Some(path)) =
                (f.get("type").and_then(Value::as_str), f.get("path").and_then(Value::as_str))
            else {
                return None;
            };
            let size = f.get("size").and_then(Value::as_f64).unwrap_or(f64::NAN);
            let keep = re!(r"(?i)\.gguf$").is_match(path)
                && !path.contains('/')
                && !re!(r"(?i)^(mmproj|mtp|imatrix)[-_]").is_match(path)
                && !re!(r"(?i)[-_.](bf16|f16|f32)\.gguf$").is_match(path)
                && !re!(r"(?i)denseonly").is_match(path)
                && size > 2e9;
            keep.then(|| HfFile { file: path.into(), size, quant: quant_of(path) })
        })
        .collect();
    out.sort_by(|a, b| a.size.total_cmp(&b.size));
    Ok(out)
}
/// "Qwen4-35B-A3B-Heretic-IQ3_M.gguf" → "IQ3_M"; "…-abliterated-Mix-31G.gguf" → "Mix-31G".
pub fn quant_of(file: &str) -> String {
    let name = re!(r"(?i)\.gguf$").replace(file, "").into_owned();
    if let Some(m) =
        rx!(r"(?:^|[-_.])((?:Mix-\d+G)|(?:[IU]?Q\d[\w]*?(?:_[A-Z0-9]+)*)|(?:SMX\d_[A-Z]+))$", "i").find(&name)
        && let Some(g) = m.group(1)
    {
        return name[g].to_string();
    }
    name.split(['-', '_', '.']).next_back().filter(|s| !s.is_empty()).unwrap_or(&name).to_string()
}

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
