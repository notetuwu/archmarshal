// Guests' uploads, written by Archmarshal's own process: the one that answers the internet (guest/) can write nothing
// anywhere, it hands over what arrives piece by piece (desk/). Everything that limits an upload is kept here.
use super::desk::no;
use super::limits::LIMITS;
use super::upload_names::refused_name;
use super::upload_usage::{new_file, note_sent, today};
use crate::base::task::Line;
use crate::base::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use tokio::io::AsyncWriteExt;

pub use super::upload_usage::{count_folder, reset_uploads, upload_usage};

/// A file at most: 2 GB (an upload is refused before or as it goes past this).
pub const MAX_UPLOAD: u64 = 2 * 1024 * 1024 * 1024;
const HALF: &str = "The upload stopped half-way.";

/// One upload under way. `still`: whether its guest may (still) add files there, asked again every few seconds.
struct Upload {
    who: String,
    target: String,
    fh: RefCell<Option<tokio::fs::File>>,
    declared: u64,
    size: Cell<u64>,
    still: Rc<dyn Fn() -> bool>,
    looked: Cell<i64>,
    idle: RefCell<Option<Timer>>,
    from: u64,
    line: Line,
    over: Cell<bool>,
}
thread_local! {
    /// How many uploads a guest has under way.
    static BUSY: RefCell<HashMap<String, usize>> = RefCell::new(HashMap::new());
    /// Bytes announced by uploads under way and not written yet, everyone's: room on the disk that is spoken for.
    static COMING: Cell<u64> = const { Cell::new(0) };
    static OPEN: RefCell<HashMap<String, Rc<Upload>>> = RefCell::new(HashMap::new());
}
fn coming_less(n: u64) {
    COMING.set(COMING.get().saturating_sub(n));
}
fn freed(who: &str) {
    BUSY.with_borrow_mut(|b| {
        let left = b.get(who).copied().unwrap_or(1).saturating_sub(1);
        if left > 0 {
            b.insert(who.to_string(), left);
        } else {
            b.remove(who);
        }
    });
}
/// (The front ends an upload that sends nothing, sooner: this is for one it forgot.)
fn wake(id: &str, u: &Upload) {
    let id = id.to_string();
    let t = after(LIMITS.upload_idle_ms * 2, move || {
        go(drop_upload(id));
    });
    if let Some(old) = u.idle.replace(Some(t)) {
        old.stop();
    }
}

/// Room left on the disk a folder is on; None when it can't say.
pub fn free_space(dir: &str) -> Option<u64> {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        let wide: Vec<u16> = std::ffi::OsStr::new(dir).encode_wide().chain([0]).collect();
        let mut avail = 0u64;
        // SAFETY: a path ending in 0, and a number to write to.
        unsafe {
            windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW(
                windows::core::PCWSTR(wide.as_ptr()),
                Some(&mut avail),
                None,
                None,
            )
            .ok()?;
        }
        Some(avail)
    }
    #[cfg(unix)]
    {
        let c = std::ffi::CString::new(dir).ok()?;
        // SAFETY: a path ending in 0, and a struct for the answer.
        unsafe {
            let mut s: libc::statvfs = std::mem::zeroed();
            (libc::statvfs(c.as_ptr(), &mut s) == 0).then(|| s.f_bavail as u64 * s.f_frsize as u64)
        }
    }
}

#[derive(Default)]
pub struct BeginOpts {
    /// A new file of the caller's at that exact place (a new version being written before it takes the old one's place).
    pub into: Option<String>,
    pub max: Option<u64>,
}
/// Begins an upload by guest `who` into `dir`; answers with what the rest of it goes by. Refused before a byte is
/// written: without a Content-Length (411), past MAX_UPLOAD (413), with LIMITS.uploads_at_once of theirs under way
/// already, past their files or bytes for the day (429), when it would leave less than limits.rs's room free on that
/// disk (507), or under a name upload_names.rs refuses. Written to a new name only, and taken away again when it doesn't
/// arrive whole. `from`: who hands it over; when that ends, so does the upload (drop_uploads).
pub async fn begin_upload(
    dir: &str,
    name: &str,
    length: Option<&str>,
    who: &str,
    still: Rc<dyn Fn() -> bool>,
    from: u64,
    opts: BeginOpts,
) -> Res<String> {
    let declared = length.filter(|l| !l.is_empty()).map(|l| js::number(&Value::from(l))).unwrap_or(f64::NAN);
    if !(declared.is_finite() && declared.fract() == 0.0 && declared >= 0.0 && declared <= 9_007_199_254_740_991.0) {
        return Err(no(411, "Say how large the file is (Content-Length)."));
    }
    let declared = declared as u64;
    if declared > MAX_UPLOAD {
        return Err(no(413, "That file is too large (2 GB at most)."));
    }
    if let Some(max) = opts.max.filter(|m| declared > *m) {
        return Err(no(413, &format!("That file is too large ({} MB at most).", (max as f64 / 1048576.0).round())));
    }
    let n = js::trim(name);
    let parts = crate::drive::segments(&Value::from(if n.is_empty() { "upload" } else { n }))?;
    if parts.len() != 1 {
        return Err(Fail::kind("PathError", "That isn't a plain file name."));
    }
    let clean = &parts[0];
    let why = refused_name(clean);
    if !why.is_empty() {
        return Err(no(403, why));
    }
    if BUSY.with_borrow(|b| b.get(who).copied().unwrap_or(0)) >= LIMITS.uploads_at_once {
        return Err(no(429, "Wait for your other uploads to finish."));
    }
    let (files_today, bytes_today) = today(who);
    if files_today >= LIMITS.upload_files_per_day || bytes_today + declared > LIMITS.upload_bytes_per_day {
        return Err(no(429, "That's as much as can be uploaded today. Try again tomorrow."));
    }
    // (A disk that can't say: no check.)
    if let Some(free) = free_space(dir)
        && (free as i128) - (COMING.get() as i128) - (declared as i128) < LIMITS.disk_keep_free as i128
    {
        return Err(no(507, "There isn't enough room left for that."));
    }
    BUSY.with_borrow_mut(|b| *b.entry(who.to_string()).or_default() += 1);
    note_sent(who, declared);
    COMING.set(COMING.get() + declared);
    // (`into`: never over anything there either.)
    let made = match &opts.into {
        Some(into) => match tokio::fs::OpenOptions::new().write(true).create_new(true).open(into).await {
            Ok(f) => Ok((into.clone(), f)),
            Err(_) => Err(no(409, "That file is being saved already.")),
        },
        None => new_file(dir, clean).await,
    };
    let (target, fh) = match made {
        Ok(m) => m,
        Err(e) => {
            coming_less(declared);
            freed(who);
            return Err(e);
        }
    };
    let id = js::uuid();
    let u = Rc::new(Upload {
        who: who.to_string(),
        target,
        fh: RefCell::new(Some(fh)),
        declared,
        size: Cell::new(0),
        still,
        looked: Cell::new(js::now()),
        idle: RefCell::new(None),
        from,
        line: Line::default(),
        over: Cell::new(false),
    });
    OPEN.with_borrow_mut(|o| o.insert(id.clone(), u.clone()));
    wake(&id, &u);
    Ok(id)
}
fn open_one(id: &str) -> Option<Rc<Upload>> {
    OPEN.with_borrow(|o| o.get(id).cloned())
}

/// The next piece of an upload.
pub async fn add_to_upload(id: &str, piece: &[u8]) -> Res {
    let Some(u) = open_one(id) else { return Err(no(400, HALF)) };
    u.line
        .run(async {
            if u.over.get() {
                return Err(no(400, HALF));
            }
            wake(id, &u);
            if u.size.get() + piece.len() as u64 > u.declared {
                return Err(no(413, "More came than was announced."));
            }
            // (Their access may have been taken away since it began.)
            if js::now() - u.looked.get() > 5000 {
                u.looked.set(js::now());
                if !(u.still)() {
                    return Err(no(403, "You can only look here, not upload."));
                }
            }
            u.size.set(u.size.get() + piece.len() as u64);
            coming_less(piece.len() as u64);
            let Some(mut fh) = u.fh.take() else { return Err(no(400, HALF)) };
            let r = fh.write_all(piece).await;
            u.fh.replace(Some(fh));
            r.map_err(|e| no(if crate::base::err::code(&e) == "ENOSPC" { 507 } else { 400 }, HALF))
        })
        .await
}

async fn close(id: &str, u: &Upload, whole: bool) {
    OPEN.with_borrow_mut(|o| o.remove(id));
    u.line
        .run(async {
            if u.over.get() {
                return;
            }
            u.over.set(true);
            if let Some(t) = u.idle.take() {
                t.stop();
            }
            if let Some(mut fh) = u.fh.take() {
                let _ = fh.flush().await;
                drop(fh);
            }
            coming_less(u.declared - u.size.get());
            if !whole {
                let _ = tokio::fs::remove_file(&u.target).await;
            }
            freed(&u.who);
        })
        .await
}

/// It has all arrived: the name it was kept under, and its size. On Windows it's marked as come from the internet, as a
/// browser's download is, so Windows and Office are as careful with it.
pub async fn end_upload(id: &str) -> Res<(String, u64)> {
    let Some(u) = open_one(id) else { return Err(no(400, HALF)) };
    u.line.run(async {}).await;
    let whole = u.size.get() == u.declared && (u.still)();
    close(id, &u, whole).await;
    if !whole {
        return Err(no(400, HALF));
    }
    if cfg!(windows) {
        // (A disk without such marks: none.)
        let _ = tokio::fs::write(format!("{}:Zone.Identifier", u.target), "[ZoneTransfer]\r\nZoneId=3\r\n").await;
    }
    let name = std::path::Path::new(&u.target).file_name().map(files::text).unwrap_or_default();
    Ok((name, u.size.get()))
}
/// It stopped half-way: what there is of it goes.
pub async fn drop_upload(id: String) {
    if let Some(u) = open_one(&id) {
        close(&id, &u, false).await;
    }
}
/// The same for every upload someone handed over (the front's process ended, sharing is stopped).
pub async fn drop_uploads(from: u64) {
    let ids: Vec<String> =
        OPEN.with_borrow(|o| o.iter().filter(|(_, u)| u.from == from).map(|(k, _)| k.clone()).collect());
    futures_util::future::join_all(ids.into_iter().map(drop_upload)).await;
}
