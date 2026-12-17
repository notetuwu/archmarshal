// A search from start to end: its folders, its pattern, the files of each, and their matches a batch at a time until
// MAX_MATCHES, the end of the files, a cancel, or MAX_MS (a pattern that takes too long is left: "slow").
use super::Job;
use super::list::files_of;
use super::look::{File, Looker, Match, look};
use super::pattern::{globs_of, pattern_of, test};
use crate::base::*;
use crate::code::workspace::common::{bad, dirname, fold, heavy_name, is_absolute, realpath, resolve, within};
use crate::code::workspace::inside::root_of;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::Ordering::Relaxed;

const MAX_MATCHES: usize = 2000;
const MAX_MS: i64 = 15_000;
const AT_ONCE: usize = 64;

#[derive(Serialize)]
pub struct FoundFile {
    pub root: usize,
    pub path: String,
    pub matches: Vec<Match>,
}
#[derive(Serialize, Default)]
pub struct Found {
    pub files: Vec<FoundFile>,
    pub count: usize,
    pub looked: usize,
    /// Why it stopped early: too many matches ("many"), or it took too long ("slow").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cancelled: Option<bool>,
}

/// Kinds of file that are never text: not even opened.
fn not_text(f: &str) -> bool {
    re!(r"(?i)\.(png|jpe?g|gif|webp|ico|bmp|avif|tiff?|psd|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|exe|dll|so|dylib|bin|dat|class|o|obj|pyc|wasm|woff2?|ttf|otf|eot|mp[34]|m4a|wav|ogg|flac|mov|avi|mkv|webm|sqlite3?|db|gguf|safetensors|onnx|node|map)$").is_match(f)
}
fn field<'a>(b: &'a Value, k: &str) -> &'a Value {
    b.get(k).unwrap_or(&Value::Null)
}

pub async fn search(b: &Value, job: &Rc<Job>) -> Res<Found> {
    let mut out = Found::default();
    let Some(query) = field(b, "query").as_str().filter(|q| !q.is_empty()) else { return Ok(out) };
    if js::len(query) > 2000 {
        return Err(bad(400, "That's too long to search for."));
    }
    let roots = field(b, "roots").as_array().map(|r| &r[..r.len().min(20)]).unwrap_or(&[]);
    let roots = roots.iter().map(|r| root_of(r.as_str())).collect::<Res<Vec<_>>>()?;
    if roots.is_empty() {
        return Err(bad(400, "Say which folder: its full path."));
    }
    let pat = pattern_of(b)?;
    let (include, exclude) = (globs_of(field(b, "include")), globs_of(field(b, "exclude")));
    let mut open = HashMap::new();
    for o in field(b, "open").as_array().map(|o| &o[..o.len().min(400)]).unwrap_or(&[]) {
        let root = field(o, "root").as_f64().filter(|r| r.fract() == 0.0);
        if let (Some(p), Some(t), Some(r)) = (field(o, "path").as_str(), field(o, "text").as_str(), root) {
            open.insert(format!("{r}\n{}", fold(p)), t.to_string());
        }
    }
    let looker = Arc::new(Looker { pat, by_line: js::truthy(field(b, "regex")), stop: job.stop.clone() });
    let late = js::now() + MAX_MS;
    let fresh = js::truthy(field(b, "fresh"));

    for (r, root) in roots.iter().enumerate() {
        if out.more.is_some() || job.cancelled() {
            break;
        }
        let Ok(real) = realpath(root) else { continue };
        // A folder that is a link or junction to somewhere outside isn't gone into (asked once per folder).
        let mut dirs: HashMap<String, bool> = HashMap::new();
        let mut inside = |dir: &str| {
            *dirs.entry(dir.to_string()).or_insert_with(|| {
                realpath(&resolve(std::path::Path::new(root).join(dir))).is_ok_and(|p| within(&real, &p))
            })
        };
        let mut files: Vec<(String, File)> = Vec::new();
        for f in files_of(root, job, fresh).await?.iter() {
            if f.contains('\0') || is_absolute(f) {
                continue;
            }
            if f.split('/').any(|s| s == ".." || heavy_name(s)) || not_text(f) {
                continue;
            }
            if include.as_ref().is_some_and(|g| !test(g, f)) || exclude.as_ref().is_some_and(|g| test(g, f)) {
                continue;
            }
            let full = resolve(std::path::Path::new(root).join(f));
            let dir = if f.contains('/') { dirname(f) } else { ".".into() };
            if !within(root, &full) || !inside(&dir) {
                continue;
            }
            let text = open.get(&format!("{r}\n{}", fold(f))).cloned();
            files.push((f.clone(), File { full, text }));
        }
        if job.cancelled() {
            break;
        }
        let mut files = files.into_iter().peekable();
        while files.peek().is_some() && !job.cancelled() {
            let (rels, batch): (Vec<String>, Vec<File>) = files.by_ref().take(AT_ONCE).unzip();
            // (One more than fits is asked for, to know that there was more.)
            let room = MAX_MATCHES - out.count + 1;
            let l = looker.clone();
            let work = heavy(move || look(&l, &batch, room));
            let wait = (late - js::now()).max(0) as u64;
            let got = tokio::select! {
                got = work => got.ok(),
                () = sleep(wait) => None,
                () = job.signal.wait() => None,
            };
            let Some(got) = got else {
                job.stop.store(true, Relaxed);
                if !job.cancelled() {
                    out.more = Some("slow");
                }
                break;
            };
            take(&mut out, r, &rels, got, room);
            if out.more.is_some() {
                break;
            }
        }
    }
    looker.stop.store(true, Relaxed);
    Ok(out)
}

/// A batch's matches into the answer, in order, as far as there was room (a file past it wasn't looked into).
fn take(out: &mut Found, r: usize, rels: &[String], got: Vec<Option<Vec<Match>>>, mut room: usize) {
    for (rel, m) in rels.iter().zip(got) {
        if room == 0 {
            break;
        }
        let Some(mut m) = m else { continue };
        m.truncate(room);
        room -= m.len();
        out.looked += 1;
        if m.is_empty() || out.more.is_some() {
            continue;
        }
        if out.count + m.len() > MAX_MATCHES {
            m.truncate(MAX_MATCHES - out.count);
            out.more = Some("many");
        }
        if !m.is_empty() {
            out.count += m.len();
            out.files.push(FoundFile { root: r, path: rel.clone(), matches: m });
        }
    }
}
