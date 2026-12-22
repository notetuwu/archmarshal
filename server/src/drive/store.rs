// Drive's settings, kept in data/drive.json: the drives (folders on disk the person added, each with a name and a
// colour) and the pinned folders. The drives are the server's to resolve: a page asks for a drive by its id, never by
// a path.
use crate::base::*;
use crate::shared::drive::*;
use crate::store;
use std::cell::RefCell;

/// A colour is a free one, written #rrggbb (the page's colour picker).
pub fn is_hex(s: &str) -> bool {
    re!(r"(?i)^#[0-9a-f]{6}$").is_match(s)
}
/// The six colours drives wore before their colour was free (stored then as a number 0–5). A number that is still
/// there reads as the hex for it; a new drive takes its first colours from these in turn.
pub const PALETTE: [&str; 6] = ["#d64545", "#e79b2e", "#3ba55d", "#3b82c4", "#9061c9", "#2aa198"];

/// A drive's colour as hex: what's kept is #rrggbb; an old number (0–5) reads as the old palette's colour for it,
/// and anything else as the first of them.
fn as_hex(v: &Value) -> String {
    if let Some(s) = v.as_str().filter(|s| is_hex(s)) {
        return s.to_lowercase();
    }
    let n = js::number(v).floor();
    PALETTE[if n.is_finite() { n.clamp(0.0, 5.0) as usize } else { 0 }].into()
}

thread_local! {
    static CUR: RefCell<Option<DriveState>> = const { RefCell::new(None) };
}
fn file() -> std::path::PathBuf {
    store::data().join("drive.json")
}
fn load() -> DriveState {
    let old: Option<Value> = std::fs::read(file()).ok().and_then(|b| serde_json::from_slice(&b).ok());
    let Some(old) = old.filter(|o| o["drives"].is_array()) else { return DriveState::default() };
    let s = |v: &Value| v.as_str().map(str::to_string).unwrap_or_default();
    DriveState {
        drives: old["drives"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|d| DriveInfo {
                id: s(&d["id"]),
                name: s(&d["name"]),
                path: s(&d["path"]),
                color: as_hex(&d["color"]),
                shared: false,
            })
            .collect(),
        pinned: old["pinned"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|p| serde_json::from_value(p.clone()).ok())
            .collect(),
    }
}
/// The state, to read or change.
pub fn with<T>(f: impl FnOnce(&mut DriveState) -> T) -> T {
    CUR.with_borrow_mut(|c| f(c.get_or_insert_with(load)))
}
/// Forgets what was read (a test's data folder of its own).
#[cfg(test)]
pub fn forget() {
    CUR.set(None);
}
pub fn write() -> Res {
    files::write_whole(&file(), js::json2(&with(|s| s.clone())).as_bytes())
}

/// The drives, pins and colours.
pub fn settings() -> Rc<DriveState> {
    Rc::new(with(|s| s.clone()))
}

/// Date.now().toString(36)
pub fn base36(mut n: u64) -> String {
    let mut out = vec![];
    loop {
        out.push(char::from_digit((n % 36) as u32, 36).unwrap_or('0'));
        n /= 36;
        if n == 0 {
            break;
        }
    }
    out.iter().rev().collect()
}

pub use super::drives::*;
