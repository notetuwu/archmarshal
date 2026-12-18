// Ticking or unticking a box in a file on disk that isn't open in the editor.
use super::common::{KEEP, MAX_SIZE};
use super::paths::{at, root_of};
use crate::base::err::code;
use crate::base::*;
use std::path::Path;

/// Math.floor(Number(v))
fn whole(v: &Value) -> f64 {
    js::number(v).floor()
}
/// Can't be changed now: no permission, or another program has it open.
fn held(e: &std::io::Error) -> bool {
    matches!(code(e), "EPERM" | "EACCES" | "EBUSY")
}

/// Ticks or unticks the box at a line of a file on disk: only that one character changes, and only when the line still
/// is what the page saw (`expect`: its first KEEP characters) and still has a box there.
pub fn tick(b: &Value) -> Res<Value> {
    let none = Value::Null;
    let get = |k: &str| b.get(k).unwrap_or(&none);
    let root = root_of(get("root"))?;
    let (full, _) = at(&root, get("path"))?;
    let (line, col) = (whole(get("line")), whole(get("col")));
    if !(line >= 1.0) || !(col >= 1.0) {
        bail!(400; "Say which line and where the box is in it.");
    }
    let Ok(st) = std::fs::symlink_metadata(&full) else { bail!(404; "That file isn't there (anymore).") };
    if !st.is_file() {
        bail!(400; "That isn't a plain file.");
    }
    if st.len() > MAX_SIZE {
        bail!(400; "That file is too big to change from here.");
    }
    let buf = std::fs::read(&full)?;
    if buf[..buf.len().min(8192)].contains(&0) {
        bail!(400; "That file isn't plain text.");
    }
    let Ok(text) = std::str::from_utf8(&buf) else { bail!(400; "That file isn't plain text.") };
    // (Lines and places are counted as the page counts them: in UTF-16 units.)
    let text: Vec<u16> = text.encode_utf16().collect();
    let changed = || fail!(409; "That line changed since it was read. Look again, then tick it.");
    let mut start = 0usize;
    for _ in 1..(line.min(u32::MAX as f64) as u64) {
        match text[start..].iter().position(|&c| c == b'\n' as u16) {
            Some(i) => start += i + 1,
            None => return Err(changed()),
        }
    }
    let end = text[start..].iter().position(|&c| c == b'\n' as u16).map_or(text.len(), |i| start + i);
    let mut was = &text[start..end];
    if was.last() == Some(&(b'\r' as u16)) {
        was = &was[..was.len() - 1];
    }
    // (`col`: where the "[" is, from 1.)
    let col = col.min(u32::MAX as f64) as usize;
    let unit = |i: usize| was.get(i).copied();
    let expected = match b.get("expect") {
        Some(Value::String(e)) => was[..was.len().min(KEEP)] == e.encode_utf16().collect::<Vec<_>>()[..],
        _ => true,
    };
    let boxed = matches!(unit(col), Some(c) if c == b' ' as u16 || c == b'x' as u16 || c == b'X' as u16);
    if !expected || unit(col - 1) != Some(b'[' as u16) || unit(col + 1) != Some(b']' as u16) || !boxed {
        return Err(changed());
    }
    let mark = if js::truthy(get("done")) { b'x' } else { b' ' } as u16;
    let mtime = |p: &Path| js::ms(std::fs::metadata(p).and_then(|m| m.modified()));
    if text[start + col] == mark {
        return Ok(json!({ "ok": true, "mtime": js::ms(st.modified()) }));
    }
    let mut next = text;
    next[start + col] = mark;
    let next = String::from_utf16_lossy(&next);
    write(&full, next.as_bytes(), &st)?;
    Ok(json!({ "ok": true, "mtime": mtime(&full) }))
}

/// Written beside it first, then put in its place, so nothing ever reads half of it (the name is one the folder's
/// watcher leaves out).
fn write(full: &Path, next: &[u8], st: &std::fs::Metadata) -> Res {
    let name = full.file_name().map(files::text).unwrap_or_default();
    let tmp = full.with_file_name(format!(".{name}.am-{}.tmp", hex::encode(js::random(4))));
    let done = (|| -> std::io::Result<()> {
        let mut o = std::fs::OpenOptions::new();
        o.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut o, std::os::unix::fs::PermissionsExt::mode(&st.permissions()));
        #[cfg(not(unix))]
        let _ = st;
        std::io::Write::write_all(&mut o.open(&tmp)?, next)?;
        match std::fs::rename(&tmp, full) {
            // (Another program has it open, which stops the swap on Windows but not always writing into it.)
            Err(e) if held(&e) => std::fs::write(full, next),
            r => r,
        }
    })();
    let _ = std::fs::remove_file(&tmp);
    done.map_err(|e| {
        let why = if held(&e) {
            "The file can't be changed right now (no permission, or another program has it open).".to_string()
        } else {
            e.to_string()
        };
        fail!(400; "{why}")
    })
}
