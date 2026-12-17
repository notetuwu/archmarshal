// Image thumbnails for Drive, kept in data/drive-thumbs — never inside a drive. They're drawn in a locked program of
// their own (pictures.rs): a picture may be one a guest uploaded, and nothing here looks inside it.
// The cache key holds the file's size and time, so a changed picture gets a new thumbnail on its own.
// HEIC/HEIF pictures (iPhones') have a thumbnail too, and with `full` a JPEG of the whole picture (at most 2560 on its
// longer side) for the viewer, which can't show HEIC itself.
use super::pictures::{Whose, Wish, draw};
use super::safe::{ext_name, resolve};
use crate::base::task::Shared;
use crate::base::*;
use sha1::{Digest, Sha1};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

const SIZE: u32 = 360;
const FULL_SIDE: u32 = 2560;
/// A picture file larger than this gets no thumbnail: it's read whole. (A phone's HEIC is a few MB.)
const BYTES_MAX: u64 = 100 * 1024 * 1024;
const HEIC_MAX: u64 = 64 * 1024 * 1024;

/// What the thumbnails may take together: past it those not looked at for longest go. (Until 2026-12-15 they were
/// kept for good, also of pictures long gone: a guest could fill the disk Archmarshal is on with them.)
pub const CACHE_MAX: u64 = 1024 * 1024 * 1024;
const CACHE_EVERY: u64 = 200;
const KEEP_FREE: u64 = 2 * 1024 * 1024 * 1024;
thread_local! {
    static MADE: Cell<u64> = const { Cell::new(0) };
    static TRIMMING: Cell<bool> = const { Cell::new(false) };
    /// The same picture asked for twice at once is drawn once.
    static DRAWING: RefCell<HashMap<PathBuf, Shared<bool>>> = RefCell::default();
}

pub async fn trim_thumbs(dir: PathBuf) {
    if TRIMMING.replace(true) {
        return;
    }
    let _ = heavy(move || {
        let Ok(rd) = std::fs::read_dir(&dir) else { return }; // (no cache yet)
        let mut files: Vec<(PathBuf, u64, f64)> = rd
            .flatten()
            .filter_map(|d| {
                let st = std::fs::metadata(d.path()).ok().filter(|s| s.is_file())?;
                Some((d.path(), st.len(), js::ms(st.modified())))
            })
            .collect();
        let mut all: u64 = files.iter().map(|f| f.1).sum();
        if all <= CACHE_MAX {
            return;
        }
        files.sort_by(|a, b| a.2.partial_cmp(&b.2).unwrap_or(std::cmp::Ordering::Equal));
        for f in files {
            if (all as f64) <= CACHE_MAX as f64 * 0.8 {
                break;
            }
            if std::fs::remove_file(&f.0).is_ok() {
                all -= f.1;
            }
        }
    })
    .await;
    TRIMMING.set(false);
}
fn room_in(dir: &str) -> bool {
    crate::maps::space_of(Some(dir)).0.is_none_or(|free| free as u64 > KEEP_FREE)
}

fn cache_path(cache: &str, file: &str, size: u64, mtime: f64, full: bool) -> PathBuf {
    let key = format!("{file}|{size}|{}{}", js::num(mtime.round()), if full { "|full" } else { "" });
    let hex = hex::encode(Sha1::digest(key.as_bytes()));
    Path::new(cache).join(format!("{}.jpg", &hex[..24]))
}
fn is_heic(file: &str) -> bool {
    re!(r"(?i)\.(heic|heif)$").is_match(file)
}

/// The thumbnail of an image as a path to serve, or None when the file isn't an image or can't be read. Made on the
/// spot the first time (a second call finds it in the cache). `full`: a HEIC picture whole, as a JPEG (only HEIC:
/// other pictures the browser shows from the file itself). `whose`: who asks, the owner or a guest.
pub async fn thumbnail(root: &str, cache: &str, rel: &str, full: bool, whose: Whose) -> Res<Option<String>> {
    let file = resolve(root, rel)?;
    let Ok(st) = std::fs::metadata(&file) else { return Ok(None) };
    let heic = is_heic(&file);
    let ext = ext_name(&file).trim_start_matches('.').to_lowercase();
    let known = ["jpg", "jpeg", "png", "webp", "avif", "bmp", "gif", "tiff"].contains(&ext.as_str());
    if !st.is_file() || (full && !heic) || (!heic && !known) {
        return Ok(None);
    }
    std::fs::create_dir_all(cache)?;
    let hit = cache_path(cache, &file, st.len(), js::ms(st.modified()), full);
    if hit.exists() {
        // (Looked at: it's among the last to go.)
        if let Ok(h) = std::fs::metadata(&hit) {
            if js::now() as f64 - js::ms(h.modified()) > 86_400_000.0 {
                let _ = std::fs::File::options()
                    .write(true)
                    .open(&hit)
                    .and_then(|f| f.set_modified(std::time::SystemTime::now()));
            }
        }
        return Ok(Some(files::text(hit)));
    }
    if st.len() > if heic { HEIC_MAX } else { BYTES_MAX } || !room_in(cache) {
        return Ok(None);
    }
    let have = DRAWING.with_borrow(|d| d.get(&hit).cloned());
    let job = match have {
        Some(j) => j,
        None => {
            let (h, f, c) = (hit.clone(), file.clone(), PathBuf::from(cache));
            let j = task::shared(async move {
                let mut tmp = h.clone().into_os_string();
                tmp.push(".tmp");
                let tmp = PathBuf::from(tmp);
                let made: Res = async {
                    let bytes = tokio::fs::read(&f).await?;
                    let side = if full { FULL_SIDE } else { SIZE };
                    let jpeg = draw(whose, Wish { bytes, heic, side, square: !full, webp: false }).await?;
                    tokio::fs::write(&tmp, jpeg).await?;
                    std::fs::rename(&tmp, &h)?;
                    Ok(())
                }
                .await;
                DRAWING.with_borrow_mut(|d| d.remove(&h));
                match made {
                    Ok(()) => {
                        let n = MADE.get();
                        MADE.set(n + 1);
                        if n % CACHE_EVERY == 0 {
                            go(trim_thumbs(c));
                        }
                        true
                    }
                    // (A picture that can't be read: no thumbnail, the file itself still downloads.)
                    Err(_) => {
                        let _ = std::fs::remove_file(&tmp);
                        false
                    }
                }
            });
            DRAWING.with_borrow_mut(|d| d.insert(hit.clone(), j.clone()));
            j
        }
    };
    Ok(job.await.then(|| files::text(hit)))
}
