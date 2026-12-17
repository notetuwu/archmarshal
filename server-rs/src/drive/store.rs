// Drive's settings, kept in data/drive.json: the drives (folders on disk the person added, each with a name and a
// colour) and the pinned folders. The drives are the server's to resolve: a page asks for a drive by its id, never by
// a path.
use super::private::{SYSTEM_DISK, is_system_disk};
use crate::base::*;
use crate::shared::drive::*;
use crate::store;
use std::cell::RefCell;
use std::path::Path;

/// A colour is a free one, written #rrggbb (the page's colour picker).
pub fn is_hex(s: &str) -> bool {
    re!(r"(?i)^#[0-9a-f]{6}$").is_match(s)
}
/// The six colours drives wore before their colour was free (stored then as a number 0–5). A number that is still
/// there reads as the hex for it; a new drive takes its first colours from these in turn.
const PALETTE: [&str; 6] = ["#d64545", "#e79b2e", "#3ba55d", "#3b82c4", "#9061c9", "#2aa198"];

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
fn write() -> Res {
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
fn base_name(p: &str) -> String {
    let t = p.trim_end_matches(['\\', '/']);
    let n = t.rsplit(['\\', '/']).next().unwrap_or("");
    if cfg!(windows) && re!(r"^[A-Za-z]:$").is_match(n) { String::new() } else { n.to_string() }
}

/// A folder as a drive: the path must be a folder that is there and not added already, and not the whole disk the
/// system is on (the sign-ins of every program are on it, and a drive can be shared).
pub fn add_drive(name: &str, dir: &str) -> Res<DriveInfo> {
    let t = dir.trim();
    let t = t.strip_prefix('"').unwrap_or(t);
    let t = t.strip_suffix('"').unwrap_or(t);
    let p = files::text(files::resolve(t));
    if !std::fs::metadata(&p).is_ok_and(|m| m.is_dir()) {
        bail!("There is no folder at {p}.");
    }
    if is_system_disk(&p) {
        return Err(fail!(
            "{} can't be a drive: your system, programs and sign-ins are on it. Add single folders of it instead.",
            *SYSTEM_DISK
        )
        .status(400));
    }
    let taken =
        with(|s| s.drives.iter().any(|d| files::text(files::resolve(&d.path)).to_lowercase() == p.to_lowercase()));
    if taken {
        bail!("That folder is already a drive.");
    }
    let r = js::random(1)[0] as u64 % 97;
    let name = name.trim();
    let name = if !name.is_empty() {
        name.to_string()
    } else {
        let b = base_name(&p);
        if !b.is_empty() {
            b
        } else {
            Some(p.trim_end_matches(['\\', '/'])).filter(|s| !s.is_empty()).unwrap_or(&p).to_string()
        }
    };
    let drive = with(|s| DriveInfo {
        id: format!("d{}{r}", base36(js::now() as u64)),
        name,
        path: p.clone(),
        color: PALETTE[s.drives.len() % PALETTE.len()].into(),
    });
    with(|s| s.drives.push(drive.clone()));
    write()?;
    Ok(drive)
}

pub fn remove_drive(id: &str) -> Res {
    with(|s| {
        s.drives.retain(|d| d.id != id);
        s.pinned.retain(|p| p.drive != id);
    });
    write()
}

/// The drive a request names, or an error saying which.
pub fn drive_of(id: &str) -> Res<DriveInfo> {
    let Some(d) = with(|s| s.drives.iter().find(|x| x.id == id).cloned()) else {
        return Err(fail!(409; "That drive isn't set up."));
    };
    if !std::fs::metadata(&d.path).is_ok_and(|m| m.is_dir()) {
        return Err(fail!(409; "The drive {} ({}) isn't there.", d.name, d.path));
    }
    Ok(d)
}

/// A folder pinned for quick reach: stored as its drive and the path inside it.
pub fn add_pin(drive_id: &str, rel: &str) -> Res<DrivePin> {
    let Some(d) = with(|s| s.drives.iter().find(|x| x.id == drive_id).cloned()) else {
        bail!("That drive isn't set up.")
    };
    let clean: Vec<&str> = re!(r"[\\/]+").split(rel).filter(|x| !x.is_empty() && *x != ".").collect();
    if clean.contains(&"..") {
        bail!("That path isn't allowed.");
    }
    let clean = clean.join("/");
    let full = Path::new(&d.path).join(&clean);
    if !std::fs::metadata(&full).is_ok_and(|m| m.is_dir()) {
        bail!("That folder isn't there.");
    }
    if let Some(p) = with(|s| s.pinned.iter().find(|p| p.drive == drive_id && p.rel == clean).cloned()) {
        return Ok(p);
    }
    let name = if clean.is_empty() { d.name.clone() } else { clean.rsplit('/').next().unwrap_or("").to_string() };
    let pin = DrivePin { id: format!("p{}", base36(js::now() as u64)), drive: drive_id.into(), rel: clean, name };
    with(|s| s.pinned.push(pin.clone()));
    write()?;
    Ok(pin)
}

pub fn remove_pin(id: &str) -> Res {
    with(|s| s.pinned.retain(|p| p.id != id));
    write()
}

/// What a drive is called on the page.
pub fn rename_drive(id: &str, name: &str) -> Res {
    if !with(|s| s.drives.iter().any(|d| d.id == id)) {
        bail!("That drive isn't set up.");
    }
    let clean = name.trim();
    if clean.is_empty() {
        bail!("The drive needs a name.");
    }
    with(|s| s.drives.iter_mut().filter(|d| d.id == id).for_each(|d| d.name = clean.into()));
    write()
}

/// The colour the drive's icon wears: a free one, #rrggbb (anything else is refused).
pub fn set_color(id: &str, color: &Value) -> Res {
    if !with(|s| s.drives.iter().any(|d| d.id == id)) {
        bail!("That drive isn't set up.");
    }
    let Some(c) = color.as_str().filter(|c| is_hex(c)) else { return Err(fail!(400; "A colour is #rrggbb.")) };
    with(|s| s.drives.iter_mut().filter(|d| d.id == id).for_each(|d| d.color = c.to_lowercase()));
    write()
}

/// The disks of this computer that could be added whole: the letters that are there (Windows), but for the one the
/// system is on. Elsewhere there are none to offer: "/" is the system's, and other disks are added by their folder.
pub fn available_drives() -> Vec<String> {
    if !cfg!(windows) {
        return vec![];
    }
    (b'A'..=b'Z')
        .map(|c| format!("{}:\\", c as char))
        .filter(|l| !is_system_disk(l) && std::fs::metadata(l).is_ok_and(|m| m.is_dir()))
        .collect()
}
