// Which pages the browser may open: an address on this computer or a file in the chat's folders, and a page that
// led elsewhere left again.
use super::protocol::{send, settle};
use super::state::{Browser, says, short};
use crate::base::Res;
use crate::code::policy::npath;
use crate::code::policy::{ci, is_local_url};
use crate::shared::code::CodeAllow;
use serde_json::json;

const SEP: &str = if cfg!(windows) { "\\" } else { "/" };

/// The address as the browser takes it, when it may be opened: a page on this computer, or a file in the chat's
/// folders (a path is taken as a file there). Fails with what the model is told otherwise.
pub fn address_of(chat_id: &str, said: &str) -> Res<String> {
    let mut url = crate::base::js::trim(said).to_string();
    if url.is_empty() {
        return Err(says("Say which page: its address, for example http://localhost:3000."));
    }
    if url == "about:blank" {
        return Ok(url);
    }
    let chat = crate::store::read_chat(chat_id);
    let folder = chat.as_ref().map_or(String::new(), |c| {
        let place = c.place.as_ref().map(|p| p.path.clone()).filter(|p| !p.is_empty());
        place.or_else(|| c.code.as_ref().map(|c| c.folder.clone())).unwrap_or_default()
    });
    let as_file = |file: &str| -> Res<String> {
        let Some(chat) = chat.as_ref().filter(|_| !folder.is_empty()) else {
            return Err(says("This chat has no folder, so only pages at localhost can be opened."));
        };
        let scope = crate::code::scope_of(chat, &folder);
        let full = npath::resolve(&[&folder, file]);
        let inside = scope.roots.iter().any(|r| {
            let rel = npath::relative(&npath::resolve(&[r]), &full);
            rel.is_empty() || (rel != ".." && !rel.starts_with(&format!("..{SEP}")) && !npath::is_absolute(&rel))
        });
        if !inside {
            return Err(says(format!("Only files in this chat's folders can be opened, not {full}.")));
        }
        if crate::code::hidden(&scope, &full) {
            return Err(says("That file is kept from you by the user's settings for this project."));
        }
        if !std::path::Path::new(&full).exists() {
            return Err(says(format!("There is no file {full}.")));
        }
        url::Url::from_file_path(&full).map(String::from).map_err(|_| says(format!("There is no file {full}.")))
    };
    if crate::re!(r"(?i)^file:").is_match(&ci(&url)) {
        let not = || says(format!("That isn't a file address: {}", short(&url, 100)));
        let path = crate::code::policy::urls::file_url_to_path(&url).ok_or_else(not)?;
        let hash = url::Url::parse(&url).ok().and_then(|u| u.fragment().map(|f| format!("#{f}")));
        return Ok(as_file(&path)? + hash.as_deref().filter(|h| *h != "#").unwrap_or(""));
    }
    // (A path: "index.html", "C:\…\page.html"; what follows a ? or # goes along: "index.html#view=gate".)
    let cut = url.find(['?', '#']).unwrap_or(url.len());
    let (path, rest) = (&url[..cut], &url[cut..]);
    let path_like = crate::re!(r"^[a-zA-Z]:[\\/]").is_match(path)
        || crate::re!(r"^[.\\/]").is_match(path)
        || (crate::re!(r"(?i)\.(html?|svg|pdf|png|jpe?g|gif|webp|txt|md)$").is_match(&ci(path))
            && !crate::re!(r"(?i)^(localhost|127\.|\[::1\])").is_match(&ci(path))
            && !crate::re!(r":\d+").is_match(path));
    if !crate::re!(r"(?i)^[a-z][a-z0-9+.-]*://").is_match(&ci(&url)) && path_like {
        return Ok(as_file(path)? + rest);
    }
    if !crate::re!(r"(?i)^[a-z][a-z0-9+.-]*:").is_match(&ci(&url))
        || crate::re!(r"(?i)^(localhost|127\.\d+\.\d+\.\d+):\d+").is_match(&ci(&url))
    {
        url = format!("http://{url}");
    }
    let Ok(u) = url::Url::parse(&url) else {
        return Err(says(format!("That isn't an address: {}", short(said, 100))));
    };
    if (u.scheme() != "http" && u.scheme() != "https") || !is_local_url(u.as_str()) {
        let host = match (u.host_str(), u.port()) {
            (Some(h), Some(p)) => format!("{h}:{p}"),
            (Some(h), None) if !h.is_empty() => h.to_string(),
            _ => format!("{}:", u.scheme()),
        };
        let loop_ = chat.as_ref().and_then(|c| c.code.as_ref()).is_some_and(|c| c.allow == CodeAllow::Loop);
        let next = if loop_ {
            "Note what you needed from there with loop_note and go on without it."
        } else {
            "Tell the user if you need that page; they can open it themselves."
        };
        return Err(says(format!(
            "This browser only opens pages on this computer (http://localhost:…, http://127.0.0.1:…, or a file in this chat's folders), not {host}. {next}"
        )));
    }
    Ok(u.into())
}

fn may_stay(url: &str) -> bool {
    url == "about:blank"
        || crate::re!(r"(?i)^file:").is_match(&ci(url))
        || (crate::re!(r"(?i)^https?:").is_match(&ci(url)) && is_local_url(url))
        || crate::re!(r"(?i)^(chrome-error|data|blob):").is_match(&ci(url))
}

/// After a click or a key: a page that led away from this computer is left again. What to say of it ("" when it
/// stayed).
pub async fn stayed(b: &Browser) -> String {
    let at = b.url();
    if may_stay(&at) {
        return String::new();
    }
    let host = url::Url::parse(&at).ok().map(|u| match (u.host_str(), u.port()) {
        (Some(h), Some(p)) => format!("{h}:{p}"),
        (h, _) => h.unwrap_or("").to_string(),
    });
    let where_ = host.unwrap_or(at);
    let _ = send(b, "Page.navigate", json!({ "url": "about:blank" }), 10_000).await;
    settle(b, 1500).await;
    format!(
        "That led to {where_}, which isn't on this computer: the browser left it again and shows an empty page now. Open your page again with browser_open."
    )
}
