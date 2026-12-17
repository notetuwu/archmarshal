// A guest's (or a link for apps') Drive: the shares as drives, a folder's list, a file, its thumbnail or preview,
// notes and folder colours, and the changes they may ask for (edits.rs).
use super::reply::{Reply, json, no};
use super::visitor::{APP_ROUTES, NOTHING, param, pick};
use crate::base::*;
use crate::drive::{Whose, entry_of, folder_colours, get_note, thumbnail};
use crate::share::access::*;
use crate::share::applinks::touch_link;
use crate::share::edits::{edit_asked, guest_edit};
use crate::share::etag::etag_at;
use crate::share::limits::Gate;
use crate::share::store::{contained_in, touch_share};
use crate::share::upload_names::refused_folder;
use crate::shared::drive_share::*;
use std::path::Path;
use url::Url;

thread_local! {
    /// Thumbnails being made: two at once for all guests together, the rest wait.
    static WORK: Rc<Gate> = Rc::new(Gate::new(2, 300));
}
fn base_name(p: &str) -> String {
    Path::new(p).file_name().map(files::text).unwrap_or_default()
}
pub async fn drive(
    g: &Guest,
    route: &str,
    url: &Url,
    method: &str,
    body: Option<&Value>,
    app: Option<&AppVisitor>,
) -> Res<Reply> {
    let who = app.map_or(g.email.clone(), |a| a.who.clone());
    let good = |body: Value| json(200, body, Some(&who));
    let rel = |k: &str| -> Res<String> {
        match app {
            Some(app) => in_link(app, param(url, k).as_deref()),
            None => Ok(param(url, k).unwrap_or_default()),
        }
    };
    if app.is_some() && !APP_ROUTES.contains(&route) {
        return Ok(json(403, json!({ "error": "A link for apps can only read and upload." }), Some(&who)));
    }
    if let Some(app) = app
        && route == "/state"
        && method == "GET"
    {
        // (One drive: the link's folder as its top.)
        let at = folder_in(g, &app.share, &in_link(app, Some(""))?)?;
        let name = Some(base_name(&at.full)).filter(|n| !n.is_empty()).unwrap_or_else(|| "Shared".into());
        return Ok(good(
            json!({ "drives": [{ "id": app.link.id, "name": name, "path": "", "color": "" }], "pinned": [] }),
        ));
    }
    if route == "/state" && method == "GET" {
        let live: Vec<(ShareRecord, String)> = g
            .shares
            .iter()
            .filter_map(|s| {
                let at = place_in(g, s, "").ok()?;
                let name = at.file.clone().filter(|f| !f.is_empty()).unwrap_or_else(|| base_name(&at.full));
                let name = if !name.is_empty() {
                    name
                } else if !s.rel.is_empty() {
                    s.rel.clone()
                } else {
                    "Shared".into()
                };
                Some((s.clone(), name))
            })
            .collect();
        let mut drives = vec![];
        for (s, name) in &live {
            let mut inside = false;
            for (o, _) in &live {
                inside |= contained_in(s, o)?;
            }
            if !inside {
                drives.push(json!({ "id": s.id, "name": name, "path": "", "color": "" }));
            }
        }
        return Ok(good(json!({ "drives": drives, "pinned": [] })));
    }
    let Some(s) = pick(g, app, url) else {
        return Ok(json(404, json!({ "error": "That isn't shared with you." }), Some(&who)));
    };
    // (When they last came: not worth a refusal.)
    match app {
        Some(app) => touch_link(&app.link.id),
        None => {
            if let Err(e) = touch_share(&s.id) {
                eprintln!("[share] {}", e.message);
            }
        }
    }
    if (route == "/list" || route == "/children") && method == "GET" {
        let at = folder_in(g, &s, &rel("dir")?)?;
        let folders = route == "/children";
        let q = if folders { String::new() } else { param(url, "q").unwrap_or_default() };
        if let Some(file) = &at.file {
            // (A share of one file: that file, and nothing of what lies beside it.)
            let e = if !at.rel.is_empty() || folders || !file.to_lowercase().contains(&q.to_lowercase()) {
                None
            } else {
                entry_of(&at.folder, file).await
            };
            return Ok(good(if folders {
                json!({ "children": [] })
            } else {
                json!({ "entries": e.into_iter().collect::<Vec<_>>(), "upload": false, "may": NOTHING })
            }));
        }
        let all = if folders { NOTHING } else { may_in(g, &s, &at, refused_folder(&at.inside)) };
        let may = if app.is_some() { GuestMay { upload: all.upload, ..NOTHING } } else { all };
        return Ok(Reply::List {
            folder: at.folder,
            rel: at.rel,
            q,
            folders,
            upload: may.upload,
            may,
            who,
            etags: app.is_some(),
        });
    }
    let file_route = route == "/file" || route == "/thumb" || route == "/preview";
    if file_route && (method == "GET" || method == "HEAD") {
        let at = place_in(g, &s, &rel("path")?)?;
        if at.rel.is_empty() || app.is_some_and(|a| in_link(a, Some("")).is_ok_and(|top| top == at.rel)) {
            return Err(no(400, "That isn't a file."));
        }
        if !tokio::fs::metadata(&at.full).await.is_ok_and(|m| m.is_file()) {
            return Err(no(404, "That file isn't there."));
        }
        if route == "/preview" {
            return Ok(Reply::Preview { full: at.full, who });
        }
        if route == "/thumb" {
            let cache = files::text(crate::store::data().join("drive-thumbs"));
            let full = param(url, "full").as_deref() == Some("1");
            let gate = WORK.with(Rc::clone);
            let hit = gate.run(thumbnail(&at.folder, &cache, &at.rel, full, Whose::Guests)).await?;
            let Some(hit) = hit else { return Err(no(404, "No thumbnail.")) };
            let bytes = tokio::fs::read(&hit).await?;
            return Ok(Reply::Bytes { bytes, kind: "image/jpeg".into(), keep: 604_800, who });
        }
        let download = param(url, "download").is_some_and(|d| !d.is_empty());
        return Ok(Reply::File { full: at.full, download, who });
    }
    if route == "/meta" && method == "GET" {
        // (A file's version without reading it: whether a program's copy is still the one on the disk.)
        let at = place_in(g, &s, &rel("path")?)?;
        if at.rel.is_empty() || app.is_some_and(|a| in_link(a, Some("")).is_ok_and(|top| top == at.rel)) {
            return Err(no(400, "That isn't a file."));
        }
        let st = std::fs::metadata(&at.full).ok().filter(|m| m.is_file());
        let (Some(st), Some(etag)) = (st, etag_at(&at.full)) else { return Err(no(404, "That file isn't there.")) };
        let mtime = js::ms(st.modified());
        return Ok(good(json!({ "name": base_name(&at.full), "size": st.len(), "mtime": mtime, "etag": etag })));
    }
    if route == "/folder-colours" && method == "GET" {
        // (The owner's folder colours, at the guest's paths: those under the share's folder.)
        let top = place_in(g, &s, "")?;
        let mut out = Map::new();
        for (k, v) in folder_colours(&s.drive) {
            let r = if top.file.is_some() {
                String::new()
            } else if !top.at.is_empty() {
                k.strip_prefix(&format!("{}/", top.at)).unwrap_or("").to_string()
            } else {
                k.clone()
            };
            if !r.is_empty() && !hidden(g, &s.drive, &top.root, &k)? {
                out.insert(r, Value::String(v));
            }
        }
        return Ok(good(json!({ "colours": out })));
    }
    if route == "/notes" && method == "GET" {
        let at = place_in(g, &s, &param(url, "rel").unwrap_or_default())?;
        if !Path::new(&at.full).exists() {
            return Err(no(404, GONE));
        }
        let n = get_note(&s.drive, &at.at);
        return Ok(good(json!({ "text": n.text, "updated": n.updated })));
    }
    if route == "/activity" && method == "GET" {
        return Ok(good(json!({ "events": [], "lastOpened": 0 })));
    }
    if route == "/opened" && method == "POST" {
        return Ok(good(json!({ "ok": true })));
    }
    if method == "POST" && GUEST_EDIT_ROUTES.contains(&format!("/api/drive{route}").as_str()) {
        // (Asked first without what it's about: the front reads that only once this guest may ask for it at all.)
        let Some(body) = body else {
            edit_asked(g, &s, route)?;
            return Ok(Reply::Body { who });
        };
        return Ok(good(guest_edit(g, &s, route, body).await?));
    }
    Ok(json(403, json!({ "error": "Guests can't change the folder." }), Some(&who)))
}
