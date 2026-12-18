// Shares and links for apps as the settings show them.
use crate::base::*;
use crate::share::app_visitor::owner_share;
use crate::share::applinks::AppLink;
use crate::share::store::{share_of, share_target};
use crate::shared::drive_share::ShareRecord;

fn base_name(p: &str) -> String {
    p.trim_end_matches(['/', '\\']).rsplit(['/', '\\']).next().unwrap_or("").to_string()
}
fn drive_name(id: &str) -> String {
    crate::drive::settings().drives.iter().find(|d| d.id == id).map(|d| d.name.clone()).unwrap_or_default()
}
fn with(v: impl serde::Serialize, more: Value) -> Value {
    let mut v = serde_json::to_value(v).unwrap_or_else(|_| json!({}));
    if let (Some(o), Value::Object(m)) = (v.as_object_mut(), more) {
        o.extend(m);
    }
    v
}

/// A share as the settings show it: what it is, with the folder's (or the file's) name and, when the drive or the thing
/// isn't there any more, what's wrong with it (the share then answers with that on every guest request).
pub fn share_view(s: &ShareRecord) -> Value {
    let (mut name, mut problem) = (String::new(), String::new());
    match share_target(s) {
        Ok(t) => name = base_name(&t.full),
        Err(e) => problem = e.message,
    }
    if name.is_empty() {
        name = drive_name(&s.drive);
        if name.is_empty() {
            name = base_name(&s.rel);
        }
    }
    with(s, json!({ "name": name, "problem": problem }))
}

/// A link for apps as the settings show it: whose ("" the owner's), the folder's name and where it is (the drive's name
/// and the path in it), and what's wrong with it when it opens nothing now.
pub fn app_link_view(l: &AppLink) -> Value {
    let mut problem = String::new();
    let (s, sub) = if l.by.is_empty() {
        (owner_share(l), String::new())
    } else {
        let s = share_of(l.share.as_deref().unwrap_or("")).ok().flatten();
        if s.is_none() {
            problem = "The share it went through was taken away.".into();
        }
        (s, l.rel.clone())
    };
    let at = match &s {
        Some(s) => [s.rel.as_str(), sub.as_str()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join("/"),
        None => l.rel.clone(),
    };
    if let Some(sh) = &s
        && problem.is_empty()
        && let Err(e) = share_target(sh)
    {
        problem = e.message;
    }
    let drive_id = s.as_ref().map(|s| s.drive.clone()).or_else(|| l.drive.clone()).unwrap_or_default();
    let role = if !l.by.is_empty() && l.role.as_deref() != Some("view") {
        Some(s.as_ref().map_or("view".to_string(), |s| s.role.to_string()))
    } else {
        l.role.clone()
    };
    let last = at.rsplit('/').next().unwrap_or("");
    let name = if last.is_empty() { drive_name(&drive_id) } else { last.to_string() };
    let mut where_ = vec![drive_name(&drive_id)];
    where_.extend(at.split('/').filter(|x| !x.is_empty()).map(str::to_string));
    let mut v = with(
        l,
        json!({
            "drivePath": at,
            "driveId": drive_id,
            "name": name,
            "where": where_.join(" › "),
            "problem": problem,
        }),
    );
    // (In its place among the link's own keys, as the spread put it.)
    if let Some(o) = v.as_object_mut() {
        match role {
            Some(r) => {
                o.insert("role".into(), json!(r));
            }
            None => {
                o.remove("role");
            }
        }
    }
    v
}
