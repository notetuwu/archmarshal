// Checks and errors shares and overrides share: the powers asked for, a file that can only be looked at, a folder
// closed above.
use crate::base::*;
use crate::shared::drive_share::*;

/// The powers a share or an override is asked to grant (None: none were named); an error for a name that isn't one.
pub fn powers_asked(x: &Value) -> Res<Option<Vec<GuestPower>>> {
    if x.is_null() {
        return Ok(None);
    }
    let p = clean_powers(x);
    if x.as_array().is_none_or(|a| a.len() != p.len()) {
        return Err(
            fail!(400; "What a guest may also do is a list of \"delete\", \"rename\", \"move\" and \"mkdir\"."),
        );
    }
    Ok(Some(p))
}
pub fn file_only() -> Fail {
    fail!(400; "A file can only be looked at: share its folder to let them add, delete, rename or move things.")
}
pub fn closed_at(o: &OverrideRecord, email: &str) -> Fail {
    let name = crate::drive::segments(&Value::String(o.rel.clone())).ok().and_then(|s| s.last().cloned());
    let name = name.unwrap_or_else(|| "The drive".into());
    fail!(409; "\"{name}\" is closed to {email}, and so is everything in it. Open that one to them first.")
}
