// Setting and taking away overrides: what one address gets at one path, apart from the shares.
use super::checks::{closed_at, file_only, powers_asked};
use super::file::{clean_email, drive_root, email_ok, read_all, write_all};
use super::ids::{Id, id_of, is_itself, is_sole};
use super::override_at::closed_above;
use super::read::overrides_of;
use crate::base::*;
use crate::drive::{canonical_rel, resolve, segments};
use crate::shared::drive_share::*;

/// A number as JavaScript's toString(36) writes it.
pub fn base36(mut n: u64) -> String {
    let digits = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut out = vec![];
    loop {
        out.push(digits[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    out.reverse();
    String::from_utf8(out).unwrap_or_default()
}
/// A new id: a letter, the time and a little chance (as the TypeScript made them).
pub fn new_id(letter: &str) -> String {
    let r = js::random(4);
    let n = u32::from_le_bytes([r[0], r[1], r[2], r[3]]) % 46656;
    format!("{letter}{}{}", base36(js::now().max(0) as u64), base36(n as u64))
}
fn rel_of(x: &Value) -> Res<String> {
    segments(x).map(|s| s.join("/")).map_err(|e| fail!(400; "{}", e.message))
}
fn found(drive: &str, rel: &str) -> (String, Id) {
    match drive_root(drive).and_then(|r| resolve(&r, rel)) {
        Ok(full) => {
            let id = id_of(&full);
            (full, id)
        }
        Err(_) => (String::new(), Id::default()), // not there: kept by its path
    }
}

/// Sets (or changes) what one address gets at one path: "view" or "upload" replace the shares' union there, "none"
/// removes access. One override per folder and address, whichever drive it's reached through — the same one again only
/// changes its role.
pub fn set_override(drive: &Value, rel: &Value, email: &Value, role: &Value, may: &Value) -> Res<OverrideRecord> {
    let email = clean_email(email);
    if !email_ok(&email) {
        return Err(fail!(400; "That email isn't a valid address."));
    }
    let role = match role.as_str() {
        Some("view") => OverrideRole::View,
        Some("upload") => OverrideRole::Upload,
        Some("none") => OverrideRole::None,
        _ => return Err(fail!(400; "An override says \"view\", \"upload\" or \"none\".")),
    };
    let asked = if role == OverrideRole::None { Some(vec![]) } else { powers_asked(may)? };
    let drive = if js::truthy(drive) { js::text(drive) } else { String::new() };
    if !re!(r"^[A-Za-z0-9_-]{1,40}$").is_match(&drive) {
        return Err(fail!(400; "Which drive?"));
    }
    let rel = rel_of(rel)?;
    let (full, id) = found(&drive, &rel);
    // (A file is looked at, or not: nothing is added to it, renamed in it or moved out of it.)
    let is_file = !full.is_empty() && std::fs::metadata(&full).is_ok_and(|m| m.is_file());
    if asked.as_ref().is_some_and(|a| !a.is_empty()) && is_file {
        return Err(file_only());
    }
    let Id { fid, born } = id.clone();
    if role != OverrideRole::None && !fid.is_empty() {
        let root = drive_root(&drive)?;
        let shut =
            closed_above(&overrides_of(&Value::from(email.as_str()))?, &drive, &root, &canonical_rel(&root, &rel)?);
        if let Some(shut) = shut {
            return Err(closed_at(&shut, &email));
        }
    }
    let mut store = read_all()?;
    let is_it =
        |x: &OverrideRecord| x.email == email && ((x.drive == drive && x.rel == rel) || is_itself(x, &full, &id));
    if let Some(i) = store.overrides.iter().position(is_it) {
        let mut same = store.overrides[i].clone();
        same.role = role;
        same.drive = drive.clone();
        same.rel = rel.clone();
        let may = asked.unwrap_or_else(|| if is_file { vec![] } else { same.may.clone().unwrap_or_default() });
        same.may = if may.is_empty() { None } else { Some(may) };
        if !fid.is_empty() {
            same.fid = Some(fid);
        }
        if !born.is_empty() {
            same.sole = Some(is_sole(&full, &born));
            same.born = Some(born);
        } else {
            same.born = None;
            same.sole = None;
        }
        let mut kept = vec![];
        for (j, x) in store.overrides.into_iter().enumerate() {
            if j == i {
                kept.push(same.clone());
            } else if !is_it(&x) {
                kept.push(x);
            }
        }
        store.overrides = kept;
        write_all(&store)?;
        return Ok(same);
    }
    let o = OverrideRecord {
        id: new_id("o"),
        drive,
        rel,
        email: email.clone(),
        role,
        may: asked.filter(|a| !a.is_empty()),
        fid: Some(fid).filter(|f| !f.is_empty()),
        sole: (!born.is_empty()).then(|| is_sole(&full, &born)),
        born: Some(born).filter(|b| !b.is_empty()),
        was: None,
    };
    store.overrides.push(o.clone());
    write_all(&store)?;
    Ok(o)
}

/// Takes an override away: the path is back to what the shares alone give. False when there was none.
pub fn remove_override(drive: &Value, rel: &Value, email: &Value) -> Res<bool> {
    let e = clean_email(email);
    let d = if js::truthy(drive) { js::text(drive) } else { String::new() };
    let r = rel_of(rel)?;
    let (full, id) = found(&d, &r);
    let mut store = read_all()?;
    let before = store.overrides.len();
    store.overrides.retain(|x| !(x.email == e && ((x.drive == d && x.rel == r) || is_itself(x, &full, &id))));
    if store.overrides.len() == before {
        return Ok(false);
    }
    write_all(&store)?;
    Ok(true)
}
