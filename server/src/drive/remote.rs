// Drives shared with the person by someone else's Archmarshal: added with a link for apps ("Copy link for apps…",
// share/applinks.rs), kept in data/drive-remotes.json with its token. They stand in the left bar like the others; what's
// asked of one goes on to the other computer (remote_ask.rs). The token never goes to the page.
use super::store::{PALETTE, base36, is_hex};
use crate::base::*;
use crate::shared::drive::DriveInfo;
use serde::{Deserialize, Serialize};
use std::cell::RefCell;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Remote {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub color: String,
    /// The other computer's address (https://pc.name.ts.net:8443), what the link is there, and its token.
    pub base: String,
    pub link: String,
    pub token: String,
}
impl Remote {
    pub fn info(&self) -> DriveInfo {
        let host = url::Url::parse(&self.base).ok().and_then(|u| u.host_str().map(str::to_string)).unwrap_or_default();
        DriveInfo { id: self.id.clone(), name: self.name.clone(), path: host, color: self.color.clone(), shared: true }
    }
}

thread_local! {
    static CUR: RefCell<Option<Vec<Remote>>> = const { RefCell::new(None) };
}
fn file() -> std::path::PathBuf {
    crate::store::data().join("drive-remotes.json")
}
fn with<T>(f: impl FnOnce(&mut Vec<Remote>) -> T) -> T {
    CUR.with_borrow_mut(|c| f(c.get_or_insert_with(|| files::read_json(&file()).unwrap_or_default())))
}
/// Forgets what was read (a test's data folder of its own).
#[cfg(test)]
pub fn forget_remotes() {
    CUR.set(None);
}
fn write() -> Res {
    files::write_private(&file(), &js::json2(&with(|r| r.clone())))
}
pub fn remotes() -> Vec<Remote> {
    with(|r| r.clone())
}
pub fn remote_of(id: &str) -> Option<Remote> {
    with(|r| r.iter().find(|x| x.id == id).cloned())
}

/// A link's address and token. Only https, but for this computer itself (a copy of Archmarshal beside this one).
pub fn parse_link(text: &str) -> Res<(String, String)> {
    let bad = || fail!(400; "That isn't a link for apps. In the other Archmarshal: right-click the folder in Drive, “Copy link for apps…”.");
    let u = url::Url::parse(text.trim()).map_err(|_| bad())?;
    let here = matches!(u.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    let token = u.fragment().unwrap_or_default().to_string();
    let good = u.path() == "/app" && u.username().is_empty() && re!(r"^[A-Za-z0-9_-]{43}$").is_match(&token);
    if !good || !(u.scheme() == "https" || (here && u.scheme() == "http")) {
        return Err(bad());
    }
    Ok((u.origin().ascii_serialization(), token))
}

/// Adds the folder a link opens, once the other computer said that it does.
pub async fn add_remote(text: &str) -> Res<DriveInfo> {
    let (base, token) = parse_link(text)?;
    if with(|r| r.iter().any(|x| x.token == token)) {
        bail!("That folder is already a drive.");
    }
    let mut new = Remote { base, token, ..Remote::default() };
    new.name = "Shared".into();
    let state = super::remote_ask::ask_json(&new, "/state", &[]).await?;
    let d = &state["drives"][0];
    let Some(link) = d["id"].as_str().filter(|x| re!(r"^[\w-]{1,60}$").is_match(x)) else {
        bail!("The other computer answered, but not with a shared folder.");
    };
    new.link = link.into();
    if let Some(n) = d["name"].as_str().map(str::trim).filter(|n| !n.is_empty()) {
        new.name = js::cut(n, 80).into();
    }
    let n = with(|r| r.len());
    new.id = format!("r{}{}", base36(js::now() as u64), js::random(1)[0]);
    new.color = PALETTE[(n + 3) % PALETTE.len()].into();
    let info = new.info();
    with(|r| r.push(new));
    write()?;
    Ok(info)
}

/// Taken out, renamed or coloured here; false when it isn't one of these drives. (Nothing changes over there.)
pub fn remove_remote(id: &str) -> Res<bool> {
    let had = with(|r| {
        let n = r.len();
        r.retain(|x| x.id != id);
        r.len() < n
    });
    if had {
        write()?;
    }
    Ok(had)
}
pub fn change_remote(id: &str, name: Option<&str>, color: Option<&str>) -> Res<bool> {
    let name = name.map(str::trim);
    if name == Some("") {
        bail!("The drive needs a name.");
    }
    if color.is_some_and(|c| !is_hex(c)) {
        return Err(fail!(400; "A colour is #rrggbb."));
    }
    let had = with(|r| {
        let hit = r.iter_mut().find(|x| x.id == id);
        hit.map(|x| {
            if let Some(n) = name {
                x.name = js::cut(n, 80).into();
            }
            if let Some(c) = color {
                x.color = c.to_lowercase();
            }
        })
        .is_some()
    });
    if had {
        write()?;
    }
    Ok(had)
}
