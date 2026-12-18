// The addresses invites have gone to, kept apart from the shares (data/drive-share-known.json): a share's record
// dies when it's removed, but an address an invite was issued for stays on the list, most recent first, so the
// dialog can offer the addresses Archmarshal has written to before. Only the address and when it was last invited
// are kept — never a token (tokens.rs keeps those hashes alone).
use super::store::clean_email;
use crate::base::*;
use serde::Serialize;

fn file() -> std::path::PathBuf {
    crate::store::data().join("drive-share-known.json")
}
#[derive(Clone, Debug, Serialize)]
pub struct KnownEmail {
    pub email: String,
    pub invited: f64,
}
fn read() -> Vec<KnownEmail> {
    let Some(Value::Array(s)) = files::read_json::<Value>(&file()) else { return vec![] };
    s.iter()
        .filter_map(|x| {
            let email = x.get("email")?.as_str()?.to_string();
            let invited = x.get("invited")?.as_f64()?;
            Some(KnownEmail { email, invited })
        })
        .collect()
}
fn write(list: &[Value]) -> Res {
    files::write_whole(&file(), js::json2(&list).as_bytes())
}

/// Every address an invite was issued for, most recent first.
pub fn list_known() -> Vec<KnownEmail> {
    let mut l = read();
    l.sort_by(|a, b| b.invited.partial_cmp(&a.invited).unwrap_or(std::cmp::Ordering::Equal));
    l
}

/// Notes an address as invited (as one invite is issued): its last invite is now, and the list stays one address
/// per entry, most recent first. The address is kept the way shares keep it: trimmed and lower-cased.
pub fn remember_known(email: &Value) -> Res {
    let e = clean_email(email);
    if e.is_empty() {
        return Ok(());
    }
    let mut list = vec![json!({ "email": e, "invited": js::now() })];
    let raw = match files::read_json::<Value>(&file()) {
        Some(Value::Array(s)) => s,
        _ => vec![],
    };
    // (Kept as they were read: only those that are entries, without this one.)
    list.extend(raw.into_iter().filter(|x| {
        x.get("email").and_then(Value::as_str).is_some_and(|m| m != e) && x.get("invited").is_some_and(Value::is_number)
    }));
    write(&list)
}
