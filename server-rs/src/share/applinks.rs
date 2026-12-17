// Links for apps: a long-lived, revocable bearer token for ONE folder, for a program (the trip planner) that can't
// carry a guest's HttpOnly cookie. It's sent as `Authorization: Bearer <token>` to the guest routes (desk/), which
// take it as a second kind of credential next to the session cookie. Only its SHA-256 is kept, like tokens.rs.
//
//   data/drive-share-applinks.json   [{ id, hash, by, share?, drive?, rel, role?, fid?, label, created, lastUsed }]
//
// Two kinds:
//   A guest's (`by`: their address, `share`: one of their shares, `rel`: a folder inside it). It acts as that address,
//   limited to that folder and what's under it: every request is checked fresh against their shares and overrides
//   (access.rs), so a share taken away or a folder closed to them opens nothing through it either. Removing the share
//   removes its links; removing the address's last share removes all of theirs (store/).
//   The owner's (`by`: "", `drive`, `rel`, `role`, `fid`). It acts like a share of that folder with no address: "view",
//   "upload", or "edit" (upload and delete: it may also save new versions of .json files, the old one to the trash),
//   nothing more. It's one of what's shared, listed in Settings → Sharing, and goes with Stop sharing like the rest.
//
// Whoever holds a link gets what it opens: it's like a password, and revocable.
use super::tokens::{hash, new_token, same_hash};
use crate::base::*;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::HashMap;

pub use super::applinks_follow::follow_links;

fn file() -> std::path::PathBuf {
    crate::store::data().join("drive-share-applinks.json")
}
/// A label at most this long.
const LABEL_MAX: usize = 80;
/// At most this many links per address (and for the owner).
pub const LINKS_MAX: usize = 50;
/// The token's form: 32 random bytes as base64url.
pub fn app_token_ok(t: &str) -> bool {
    re!(r"^[A-Za-z0-9_-]{43}$").is_match(t)
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppLink {
    pub id: String,
    #[serde(skip_serializing_if = "String::is_empty", default)]
    pub hash: String,
    /// The guest's address, or "" for the owner.
    pub by: String,
    /// A guest's: the share it goes through.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub share: Option<String>,
    /// The owner's: the drive.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub drive: Option<String>,
    /// A guest's: the folder inside the share; the owner's: the folder inside the drive.
    pub rel: String,
    /// What it lets a program do: the owner's "view", "upload" or "edit"; a guest's "view" when they made it to look
    /// only, else missing (it may what they may).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub role: Option<String>,
    /// The folder's number on the disk: another that takes its name isn't what the link opens, like a share's.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub fid: Option<String>,
    #[serde(default)]
    pub label: String,
    #[serde(default)]
    pub created: i64,
    #[serde(default)]
    pub last_used: i64,
}
fn link_of_value(x: &Value) -> Option<AppLink> {
    for k in ["id", "hash", "by", "rel"] {
        x.get(k)?.as_str()?;
    }
    let text = |k: &str| x.get(k).and_then(Value::as_str).map(str::to_string);
    Some(AppLink {
        id: text("id")?,
        hash: text("hash")?,
        by: text("by")?,
        share: text("share"),
        drive: text("drive"),
        rel: text("rel")?,
        role: text("role"),
        fid: text("fid"),
        label: text("label").unwrap_or_default(),
        created: js::number(&x["created"]) as i64,
        last_used: js::number(&x["lastUsed"]) as i64,
    })
}
fn damaged() -> Fail {
    fail!(409; "The list of links for apps is damaged. Settings → Sharing → Stop sharing starts it anew.")
}
/// The list. One that can't be read opens nothing (and is never written over by a new link: an error when `strict`).
pub fn read_links(strict: bool) -> Res<Vec<AppLink>> {
    let raw = match std::fs::read(file()) {
        Ok(r) => r,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(_) => return if strict { Err(damaged()) } else { Ok(vec![]) },
    };
    match serde_json::from_slice::<Value>(&raw) {
        Ok(Value::Array(s)) => Ok(s.iter().filter_map(link_of_value).collect()),
        _ if strict => Err(damaged()),
        _ => Ok(vec![]),
    }
}
pub fn links() -> Vec<AppLink> {
    read_links(false).unwrap_or_default()
}
pub fn write_links(list: &[AppLink]) -> Res {
    files::write_whole(&file(), js::json2(&list).as_bytes())
}
/// A link as it's shown: everything but its hash.
pub fn view(l: &AppLink) -> AppLink {
    AppLink { hash: String::new(), ..l.clone() }
}
fn clean_label(x: &Value) -> String {
    let s = js::text(x);
    let s: String = s.chars().map(|c| if (c as u32) < 0x20 || c as u32 == 0x7f { ' ' } else { c }).collect();
    js::cut(js::trim(&s), LABEL_MAX).to_string()
}

/// Keeps a new link (its checks are the caller's: desk/ for a guest's, api/ for the owner's): the token, once.
/// `input`'s id, hash, label, created and lastUsed are set here.
pub fn add_link(input: AppLink, label: &Value) -> Res<(String, AppLink)> {
    let mut list = read_links(true)?;
    if list.iter().filter(|x| x.by == input.by).count() >= LINKS_MAX {
        return Err(fail!(409; "That's {LINKS_MAX} links for apps already. Revoke one first."));
    }
    let token = new_token(32);
    let id = format!("a{}", base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(js::random(9)));
    let link = AppLink { id, hash: hash(&token), label: clean_label(label), created: js::now(), last_used: 0, ..input };
    list.push(link.clone());
    write_links(&list)?;
    Ok((token, view(&link)))
}

/// The link a token is (its hash looked up), or None.
pub fn link_of(token: &str) -> Option<AppLink> {
    if !app_token_ok(token) {
        return None;
    }
    let h = hash(token);
    links().into_iter().find(|x| same_hash(&x.hash, &h))
}

/// Every link (None), or an address's ("" the owner's).
pub fn list_links(by: Option<&str>) -> Vec<AppLink> {
    links().iter().filter(|x| by.is_none_or(|b| x.by == b)).map(view).collect()
}

thread_local! {
    static USED: RefCell<HashMap<String, i64>> = RefCell::new(HashMap::new());
}
/// When a link was last used (kept at most once a minute each, like touch_share).
pub fn touch_link(id: &str) {
    let last = USED.with_borrow(|u| u.get(id).copied().unwrap_or(0));
    if js::now() - last < 60_000 {
        return;
    }
    USED.with_borrow_mut(|u| u.insert(id.to_string(), js::now()));
    let mut list = links();
    if let Some(hit) = list.iter_mut().find(|x| x.id == id) {
        hit.last_used = js::now();
        let _ = write_links(&list);
    }
}

/// Revokes one link (only one of `by`'s when it's given): false when there's none.
pub fn revoke_link(id: &str, by: Option<&str>) -> Res<bool> {
    let list = read_links(true)?;
    let n = list.len();
    let left: Vec<AppLink> = list.into_iter().filter(|x| !(x.id == id && by.is_none_or(|b| x.by == b))).collect();
    if left.len() == n {
        return Ok(false);
    }
    write_links(&left)?;
    Ok(true)
}

pub enum Which<'a> {
    Share(&'a str),
    Email(&'a str),
    All,
}
/// Forgets links: those through a share, those of an address, or every one.
pub fn drop_links(which: Which) {
    if let Which::All = which {
        if file().exists() {
            let _ = write_links(&[]);
        }
        return;
    }
    let list = links();
    let n = list.len();
    let left: Vec<AppLink> = list
        .into_iter()
        .filter(|x| match which {
            Which::Share(s) => x.share.as_deref() != Some(s),
            Which::Email(e) => x.by != e,
            Which::All => false,
        })
        .collect();
    if left.len() != n {
        let _ = write_links(&left);
    }
}
