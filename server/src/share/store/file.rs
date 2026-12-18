// The shares file itself (data/drive-shares.json) read and written whole, and the drives it names (data/drive.json):
// both read fresh on every call, so a share taken away fails on the very next request.
use crate::base::*;
use crate::shared::drive_share::*;
use std::path::PathBuf;

fn file() -> PathBuf {
    crate::store::data().join("drive-shares.json")
}
fn drives_file() -> PathBuf {
    crate::store::data().join("drive.json")
}
/// An address as shares know it: trimmed and lower-cased (the same address is one guest).
pub fn clean_email(email: &Value) -> String {
    let s = if js::truthy(email) { js::text(email) } else { String::new() };
    js::trim(&s).to_lowercase()
}
pub fn email_ok(email: &str) -> bool {
    re!(r"^[^\s@]+@[^\s@]+\.[^\s@]+$").is_match(email)
}

#[derive(Clone, Debug, Default)]
pub struct Store {
    pub shares: Vec<ShareRecord>,
    pub overrides: Vec<OverrideRecord>,
}
fn damaged() -> Fail {
    Fail::kind(
        "Damaged",
        "The list of what's shared is damaged, so nothing is shared right now. Settings → Sharing → Stop sharing starts it anew.",
    )
    .status(409)
}
fn text_of(x: &Value, key: &str) -> Option<String> {
    x.get(key).and_then(Value::as_str).map(str::to_string)
}
/// One share as it's kept; None when it isn't one. (What isn't a known role is looked at only, as the TypeScript did.)
fn share_of(x: &Value) -> Option<ShareRecord> {
    let mut s = ShareRecord {
        id: text_of(x, "id")?,
        drive: text_of(x, "drive")?,
        email: text_of(x, "email")?,
        rel: js::text(&x["rel"]),
        role: if x["role"] == "upload" { ShareRole::Upload } else { ShareRole::View },
        created: js::number(&x["created"]) as i64,
        last_seen: js::number(&x["lastSeen"]) as i64,
        fid: text_of(x, "fid").filter(|f| !f.is_empty()),
        file: x["file"].as_bool().filter(|f| *f),
        may: None,
    };
    // (Only powers this copy knows of are kept: one it doesn't know grants nothing.)
    if !x["may"].is_null() {
        s.may = Some(clean_powers(&x["may"]));
    }
    Some(s)
}
fn override_of(x: &Value) -> Option<OverrideRecord> {
    let role = match x["role"].as_str() {
        Some("view") => OverrideRole::View,
        Some("upload") => OverrideRole::Upload,
        _ => OverrideRole::None,
    };
    Some(OverrideRecord {
        id: text_of(x, "id")?,
        drive: text_of(x, "drive")?,
        rel: text_of(x, "rel")?,
        email: text_of(x, "email")?,
        role,
        may: if x["may"].is_null() { None } else { Some(clean_powers(&x["may"])) },
        fid: text_of(x, "fid").filter(|f| !f.is_empty()),
        born: text_of(x, "born").filter(|f| !f.is_empty()),
        sole: x["sole"].as_bool(),
        was: x["was"].as_array().map(|a| a.iter().filter_map(|v| v.as_str().map(str::to_string)).collect()),
    })
}
/// What's there, or nothing when there's no file yet. One that's there but can't be read is an error, never "nothing":
/// written anew from nothing, every folder closed to someone would be open to them the next time it's shared.
pub fn read_all() -> Res<Store> {
    let raw = match std::fs::read(file()) {
        Ok(r) => r,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Store::default()),
        Err(_) => return Err(damaged()),
    };
    let s: Value = serde_json::from_slice(&raw).map_err(|_| damaged())?;
    let (Some(sh), Some(ov)) = (s["shares"].as_array(), s["overrides"].as_array()) else { return Err(damaged()) };
    Ok(Store {
        shares: sh.iter().filter_map(share_of).collect(),
        overrides: ov.iter().filter_map(override_of).collect(),
    })
}
/// Whether the list is there but can't be read: nothing is shared then, and only Stop sharing (remove_all_shares) helps.
pub fn shares_damaged() -> bool {
    read_all().is_err()
}
pub fn write_all(store: &Store) -> Res {
    let v = json!({ "shares": store.shares, "overrides": store.overrides });
    files::write_whole(&file(), js::json2(&v).as_bytes())
}
pub struct DriveAt {
    pub id: String,
    pub path: String,
}
pub fn drives_now() -> Vec<DriveAt> {
    let Some(d) = files::read_json::<Value>(&drives_file()) else { return vec![] };
    let Some(list) = d["drives"].as_array() else { return vec![] };
    list.iter().map(|x| DriveAt { id: js::text(&x["id"]), path: js::text(&x["path"]) }).collect()
}
/// The folder a drive is, by its id.
pub fn drive_root(drive_id: &str) -> Res<String> {
    let Some(d) = drives_now().into_iter().find(|x| x.id == drive_id) else {
        return Err(fail!(409; "That drive isn't set up."));
    };
    Ok(files::text(files::resolve(&d.path)))
}
/// Paths as the disk compares them (Windows: whatever the case).
pub fn fold(s: &str) -> String {
    if cfg!(windows) { s.to_lowercase() } else { s.to_string() }
}
/// fs.realpathSync.native: the real path, without Windows' \\?\ in front.
pub fn real(p: &str) -> Res<String> {
    let r = files::text(std::fs::canonicalize(p)?);
    Ok(match r.strip_prefix(r"\\?\UNC\") {
        Some(unc) => format!(r"\\{unc}"),
        None => r.strip_prefix(r"\\?\").map_or(r.clone(), str::to_string),
    })
}
