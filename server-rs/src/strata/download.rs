// How far a download really is: Strata's data folder, the file being got now (from its list of finished pieces),
// and the job watched every two seconds while it runs.
use super::catalog::catalog;
use super::cli::{json_of, strata};
use super::net::proxy_rate;
use super::state::{CACHE, JobRef, LIVE, Phase};
use crate::base::*;
use std::path::{Path, PathBuf};
use tokio::task::AbortHandle;

// ---- How far a download really is ---------------------------------------------------------------------------------------

/// Strata's own data folder (Strata-data: the models and the packs), as it says itself; asked once.
pub async fn strata_data_dir() -> String {
    if CACHE.with_borrow(|c| c.data_dir.is_none()) {
        let args = ["models", "explain", "Compact", "--family", "qwen4-35b-a3b", "--output", "json"];
        let d = json_of(&strata(&args, 30_000).await.out);
        let dir = match d.as_ref().and_then(|d| d.get("data_dir")) {
            Some(Value::String(s)) => s.clone(),
            _ => String::new(),
        };
        CACHE.with_borrow_mut(|c| c.data_dir = Some(dir));
    }
    CACHE.with_borrow(|c| c.data_dir.clone()).unwrap_or_default()
}
/// Where Strata keeps its model files.
pub async fn strata_models_dir() -> String {
    let d = strata_data_dir().await;
    if d.is_empty() { d } else { files::text(Path::new(&d).join("models")) }
}

/// The file being downloaded now and how much of it is here; `before`: bytes of the model's files got before this
/// one, and `nth`: which file this is (1, 2…).
#[derive(Clone, Debug, PartialEq)]
pub struct Now {
    pub file: String,
    pub done: f64,
    pub total: f64,
    pub before: f64,
    pub nth: f64,
}
struct Seen {
    file: String,
    done: f64,
    total: f64,
    at: f64,
    folder: PathBuf,
}
/// Strata prints its progress only every tenth, and a download in pieces reserves the file's room ahead, so neither
/// its lines nor the file's size say this: the list of finished pieces beside the file does (<name>.part.chunks:
/// { total, chunk, done: [[from, to), …] }).
pub fn download_now(dir: &str, since: i64) -> Option<Now> {
    let mut newest: Option<Seen> = None;
    fn look(folder: &Path, depth: u32, newest: &mut Option<Seen>) {
        let Ok(names) = std::fs::read_dir(folder) else { return };
        for n in names.flatten() {
            let full = n.path();
            let name = n.file_name().to_string_lossy().into_owned();
            if n.file_type().is_ok_and(|t| t.is_dir()) {
                if depth < 3 {
                    look(&full, depth + 1, newest);
                }
                continue;
            }
            let Some(file) = name.strip_suffix(".part.chunks") else { continue };
            let Some(d) = files::read_json::<Value>(&full) else { continue };
            let at = js::ms(std::fs::metadata(&full).and_then(|m| m.modified()));
            let num = |v: Option<&Value>| js::number(v.unwrap_or(&Value::Null));
            let (total, chunk) = (num(d.get("total")), num(d.get("chunk")));
            let Some(Value::Array(pieces)) = d.get("done") else { continue };
            if !(total > 0.0) || !(chunk > 0.0) {
                continue;
            }
            let sum: f64 = pieces
                .iter()
                .map(|r| {
                    let n = |i| r.as_array().and_then(|a| a.get(i)).map_or(f64::NAN, js::number);
                    let d = n(1) - n(0);
                    (if d.is_nan() || d == 0.0 { 0.0 } else { d }) * chunk
                })
                .sum();
            if newest.as_ref().is_none_or(|s| at > s.at) {
                *newest = Some(Seen { file: file.into(), done: total.min(sum), total, at, folder: folder.into() });
            }
        }
    }
    if !dir.is_empty() {
        look(Path::new(dir), 0, &mut newest);
    }
    // (One not touched for two minutes is a download that was given up, not this one; nor is one last touched before this
    // start: a model that was only being loaded was said to be downloading what a cancelled one had left, 2026-12-14.)
    let now = newest?;
    if js::now() as f64 - now.at > 120_000.0 || now.at < since as f64 {
        return None;
    }
    // A model in several files ("…-00002-of-00003.gguf") gets them one after the other: the earlier parts of this same
    // model that are whole beside it are what came before. Only those: the folder also holds other models of the family
    // (Balanced beside UD-IQ4_XS), which aren't part of this download.
    let (mut before, mut nth) = (0.0, 1.0);
    if let Some(p) = re!(r"^(.*)-(\d+)-of-(\d+)(\.[^.]+)$").captures(&now.file) {
        nth = p[2].parse::<f64>().unwrap_or(1.0);
        for i in 1..(nth as u64) {
            let name = format!("{}-{:0>w$}-of-{}{}", &p[1], i, &p[3], &p[4], w = p[2].len());
            if let Ok(m) = std::fs::metadata(now.folder.join(name)) {
                before += m.len() as f64;
            }
        }
    }
    Some(Now { file: now.file, done: now.done, total: now.total, before, nth })
}

/// Looks every two seconds at how far the job's download is, until the job ends.
pub fn watch_job(mine: &JobRef) -> AbortHandle {
    if let Some(w) = LIVE.with_borrow_mut(|l| l.watch.take()) {
        w.abort();
    }
    let mine = mine.clone();
    let handle = go(async move {
        let mut seen: Vec<(i64, f64)> = vec![];
        let (mut for_file, mut whole) = (String::new(), 0.0);
        loop {
            sleep(2000).await;
            if mine.borrow().phase != Phase::Running {
                return;
            }
            let started = mine.borrow().started;
            let Some(now) = download_now(&strata_models_dir().await, started) else {
                let mut j = mine.borrow_mut();
                if !j.file.is_empty() {
                    (j.file, j.done, j.total, j.rate, j.pct) = (String::new(), 0.0, 0.0, 0.0, None);
                    (j.nth, j.all_done, j.all_total) = (Some(0.0), Some(0.0), Some(0.0));
                }
                seen.clear();
                continue;
            };
            if now.file != mine.borrow().file {
                seen.clear();
            }
            seen.push((js::now(), now.done));
            // (Pieces finish in bursts, 16 at a time: the speed is taken over three minutes, so it doesn't read 0 between them.)
            while seen.len() > 2 && seen[0].0 < js::now() - 180_000 {
                seen.remove(0);
            }
            let secs = (seen[seen.len() - 1].0 - seen[0].0) as f64 / 1000.0;
            // The whole download: what was here before this file, and what the catalog says is still missing as this file
            // starts (its figure is what is left to get, this file included, so it is asked afresh for each file).
            if now.file != for_file {
                for_file = now.file.clone();
                CACHE.with_borrow_mut(|c| c.catalog = None);
                let (family, model) = (mine.borrow().family.clone(), mine.borrow().model.to_lowercase());
                let c = catalog().await;
                let left = c.models.iter().find(|m| m.family == family && m.model.to_lowercase() == model);
                let left = left.map_or(0.0, |m| m.size_gb) * 1e9;
                whole = if left >= now.total * 0.99 { now.before + left } else { 0.0 };
            }
            // (Through the proxy its speed is counted as the bytes pass, second by second; else from the pieces finished.)
            let mut j = mine.borrow_mut();
            let counted = if j.proxied == Some(true) { Some(proxy_rate()) } else { None };
            j.rate = match counted {
                Some((rate, true)) => rate,
                _ if secs > 10.0 && now.done > seen[0].1 => (now.done - seen[0].1) / secs,
                _ => 0.0,
            };
            (j.file, j.done, j.total, j.nth) = (now.file.clone(), now.done, now.total, Some(now.nth));
            (j.all_done, j.all_total, j.pct) =
                (Some(now.before + now.done), Some(whole), Some(now.done / now.total * 100.0));
        }
    })
    .abort_handle();
    LIVE.with_borrow_mut(|l| l.watch = Some(handle.clone()));
    handle
}
