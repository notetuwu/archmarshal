// The passwords kept for saved terminals: encrypted with DPAPI before they touch the disk, decrypted when asked for.
use super::shells::bad;
use crate::base::{Fail, Map, Res, Value, files, js};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;

// ---- The stored passwords: ----
// A password is encrypted with Windows' own DPAPI (this user on this computer) before it touches the disk, kept apart
// from the list it belongs to (data/term-secrets.json). It never goes to the page: when a session asks for one, the
// page sends {t:"auth"} over that session's WebSocket and the password is typed into the terminal here. Decrypted
// passwords live in memory only, until the server restarts. (Off Windows there is no DPAPI: kept as it is, in the
// 0600 file.)
fn file() -> PathBuf {
    crate::store::data().join("term-secrets.json")
}
pub fn read_secrets() -> Map<String, Value> {
    match files::read_json::<Value>(&file()) {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    }
}
pub fn write_secrets(map: &Map<String, Value>) -> Res {
    files::write_whole(&file(), js::json(map).as_bytes())
}
pub fn ids(map: &Map<String, Value>) -> Vec<String> {
    map.keys().cloned().collect()
}

#[cfg(windows)]
async fn encrypt(pw: String) -> Res<String> {
    crate::base::heavy(move || super::dpapi::protect(&pw)).await?
}
#[cfg(not(windows))]
async fn encrypt(pw: String) -> Res<String> {
    Ok(pw)
}
#[cfg(windows)]
async fn decrypt(stored: String) -> Res<String> {
    crate::base::heavy(move || super::dpapi::unprotect(&stored)).await?
}
#[cfg(not(windows))]
async fn decrypt(stored: String) -> Res<String> {
    Ok(stored)
}

thread_local! {
    /// The passwords decrypted this run, so a session that asks twice doesn't decrypt twice.
    static CACHE: RefCell<HashMap<String, String>> = RefCell::new(HashMap::new());
}
pub fn forget(id: &str) {
    CACHE.with_borrow_mut(|c| c.remove(id));
}
pub async fn secret_of(saved_id: &str) -> Res<Option<String>> {
    if let Some(hit) = CACHE.with_borrow(|c| c.get(saved_id).cloned()) {
        return Ok(Some(hit));
    }
    let map = read_secrets();
    let Some(stored) = map.get(saved_id).filter(|v| js::truthy(v)) else { return Ok(None) };
    let pw = decrypt(js::text(stored)).await?;
    CACHE.with_borrow_mut(|c| c.insert(saved_id.into(), pw.clone()));
    Ok(Some(pw))
}

/// The password a save asked for, encrypted, with the password itself (None: none given, or an empty one). Fails
/// before anything is written if it can't be encrypted, so a bad one keeps the entry out too.
pub async fn password_in(b: &Value) -> Res<Option<(String, String)>> {
    // (A null one counts as none: the TypeScript took it for the password "null".)
    let pw = match b.get("password") {
        None | Some(Value::Null) => return Ok(None),
        Some(v) => js::text(v),
    };
    if pw.is_empty() {
        return Ok(None);
    }
    if js::len(&pw) > 1000 {
        return Err(bad("That password is too long."));
    }
    let enc = encrypt(pw.clone()).await.map_err(|e| Fail::new(format!("The password couldn't be encrypted: {e}")))?;
    Ok(Some((enc, pw)))
}
pub fn store_secret(id: &str, enc: String, pw: String) -> Res {
    let mut map = read_secrets();
    map.insert(id.into(), enc.into());
    CACHE.with_borrow_mut(|c| c.insert(id.into(), pw));
    write_secrets(&map)
}
