// What kind of disk a map data folder is on (Settings → Map data says which piece wants an SSD), and how full it is.
// On Windows: the folder's drive letter → Get-Partition → Get-Disk → Get-PhysicalDisk's MediaType, asked once per
// letter and kept. Elsewhere, or when Windows can't say (a network drive, a USB stick, Storage Spaces): unknown.
use crate::base::task::Shared;
use crate::base::*;
use crate::shared::maps::DiskKind;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Clone)]
enum Known {
    Is(DiskKind),
    Asking(Shared<DiskKind>),
}
thread_local! {
    static KINDS: RefCell<HashMap<String, Known>> = RefCell::default();
}

fn letter_of(folder: &str) -> Option<String> {
    if !cfg!(windows) {
        return None;
    }
    let p = files::text(files::resolve(folder));
    re!(r"(?i)^([a-z]):").captures(&p).map(|c| c[1].to_uppercase())
}

async fn ask(letter: String) -> DiskKind {
    let ps = PathBuf::from(std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into()))
        .join("System32")
        .join("WindowsPowerShell")
        .join("v1.0")
        .join("powershell.exe");
    let cmd = format!(
        "$d = Get-Partition -DriveLetter {letter} -ErrorAction Stop | Get-Disk -ErrorAction Stop; (Get-PhysicalDisk | Where-Object DeviceId -eq \"$($d.Number)\" | Select-Object -First 1).MediaType"
    );
    let o = proc::Opts { timeout: 15_000, ..Default::default() };
    let out = proc::run(ps, &["-NoProfile", "-NonInteractive", "-Command", &cmd], o)
        .await
        .map(|r| r.out())
        .unwrap_or_default();
    if re!(r"(?i)\bSSD\b").is_match(&out) {
        DiskKind::Ssd
    } else if re!(r"(?i)\bHDD\b").is_match(&out) {
        DiskKind::Hdd
    } else {
        DiskKind::Unknown
    }
}

/// The kind of disk a folder is on, as far as it's known now (an answer still coming: unknown).
pub fn kind_of(folder: Option<&str>) -> DiskKind {
    let Some(l) = folder.and_then(letter_of) else { return DiskKind::Unknown };
    KINDS.with_borrow(|k| match k.get(&l) {
        Some(Known::Is(x)) => *x,
        _ => DiskKind::Unknown,
    })
}

/// Asks Windows about these folders' disks (each drive once), waiting at most `ms` for the answers.
pub async fn look_at(folders: &[Option<String>], ms: u64) {
    let mut waits = vec![];
    for f in folders {
        let Some(l) = f.as_deref().and_then(letter_of) else { continue };
        let known = KINDS.with_borrow(|k| k.get(&l).cloned());
        let known = known.unwrap_or_else(|| {
            let l2 = l.clone();
            let s = task::shared(async move {
                let x = ask(l2.clone()).await;
                KINDS.with_borrow_mut(|k| k.insert(l2, Known::Is(x)));
                x
            });
            let k = Known::Asking(s);
            KINDS.with_borrow_mut(|m| m.insert(l.clone(), k.clone()));
            k
        });
        if let Known::Asking(s) = known {
            waits.push(s);
        }
    }
    if !waits.is_empty() {
        let _ = tokio::time::timeout(std::time::Duration::from_millis(ms), futures_util::future::join_all(waits)).await;
    }
}

/// The folder, or the nearest one above it that exists.
fn existing(folder: &str) -> PathBuf {
    let mut at = PathBuf::from(folder);
    while !at.exists() {
        match at.parent() {
            Some(p) if p != at && !p.as_os_str().is_empty() => at = p.to_path_buf(),
            _ => break,
        }
    }
    at
}
/// Free bytes and size of a folder's disk (the folder needn't exist yet).
pub fn space_of(folder: Option<&str>) -> (Option<i64>, Option<i64>) {
    let Some(f) = folder.filter(|f| !f.is_empty()) else { return (None, None) };
    match space(&existing(f)) {
        Some((free, size)) => (Some(free as i64), Some(size as i64)),
        None => (None, None),
    }
}
#[cfg(windows)]
fn space(at: &Path) -> Option<(u64, u64)> {
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    use windows::core::HSTRING;
    let (mut free, mut size) = (0u64, 0u64);
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(at.as_os_str()), Some(&mut free), Some(&mut size), None) }.ok()?;
    Some((free, size))
}
#[cfg(unix)]
fn space(at: &Path) -> Option<(u64, u64)> {
    use std::os::unix::ffi::OsStrExt;
    let c = std::ffi::CString::new(at.as_os_str().as_bytes()).ok()?;
    let mut s: libc::statvfs = unsafe { std::mem::zeroed() };
    if unsafe { libc::statvfs(c.as_ptr(), &mut s) } != 0 {
        return None;
    }
    Some((s.f_bavail as u64 * s.f_frsize as u64, s.f_blocks as u64 * s.f_frsize as u64))
}

/// Two folders on the same drive (a move there is a rename, not a copy).
pub fn same_drive(a: &str, b: &str) -> bool {
    let (x, y) = (existing(a), existing(b));
    if !x.exists() || !y.exists() {
        return false;
    }
    device(&x).is_some_and(|d| Some(d) == device(&y))
}
#[cfg(windows)]
fn device(p: &Path) -> Option<String> {
    use windows::Win32::Storage::FileSystem::GetVolumePathNameW;
    use windows::core::HSTRING;
    let mut buf = [0u16; 1024];
    unsafe { GetVolumePathNameW(&HSTRING::from(p.as_os_str()), &mut buf) }.ok()?;
    let n = buf.iter().position(|c| *c == 0).unwrap_or(buf.len());
    Some(String::from_utf16_lossy(&buf[..n]).to_lowercase())
}
#[cfg(unix)]
fn device(p: &Path) -> Option<String> {
    use std::os::unix::fs::MetadataExt;
    std::fs::metadata(p).ok().map(|m| m.dev().to_string())
}
