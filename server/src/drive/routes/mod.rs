// Drive: folders on this computer as a file explorer inside Archmarshal (src/drive/). Its routes, /api/drive/…, answer
// what the server lets through (this computer's own page, or a paired phone): every file request names a drive by its
// id and a path inside it, and safe.rs keeps that path inside the drive. Opening something in Explorer is this
// computer's alone.
//
//   GET    /api/drive/state                       → { drives, pinned }
//   GET    /api/drive/available                   → { available: ["D:\\", …], system }   the disks that could be added whole, and the system's, which can't
//   POST   /api/drive/drives  { name, path }      a folder (or a whole disk) as a drive
//   DELETE /api/drive/drives?id=                  (the folder stays on the disk)
//   POST   /api/drive/drives/shared { link }      a folder somebody shared, by its link for apps (remote.rs)
//   POST   /api/drive/drives/rename { id, name }  · /drives/color { id, color }   (the colour is #rrggbb)
//   POST   /api/drive/pin { drive, rel }          · /unpin?id=
//   GET    /api/drive/folder-colours?drive=[&rel=] → { colours } / { colour }   the colours folders wear
//   PUT    /api/drive/folder-colours { drive, rel, color } → { ok }   · DELETE …?drive=&rel= (back to none)
//   GET    /api/drive/list?drive=&dir=&q=         → { entries }
//   GET    /api/drive/children?drive=&dir=        → { children }   (the folders only, for the tree)
//   POST   /api/drive/mkdir|rename|move|delete|write?drive=   (JSON)
//   POST   /api/drive/upload?drive=&dir=&name=    the file as the body, streamed
//   POST   /api/drive/reveal?drive= { path }      (this computer only)
//   GET    /api/drive/file?drive=&path=[&download=name]   with Range requests
//   GET    /api/drive/thumb?drive=&path=[&full=1] a JPEG, cached in data/drive-thumbs (full: a HEIC picture whole)
//   GET    /api/drive/preview?drive=&path=        → DrivePreview   the sidebar's preview of a text, office file or zip
//   GET    /api/drive/notes?drive=&rel=          → { text, updated }   one item's description
//   PUT    /api/drive/notes { drive, rel, text } → { ok }              (saves it; an activity event too)
//   GET    /api/drive/activity?drive=&rel=[&subtree=1] → { events, lastOpened }
//   POST   /api/drive/opened { drive, rel }      → { ok }   (the page says a file was opened or previewed)
//
// The parts: setup.rs (drives, pins, colours), items.rs (listing and changing), serve.rs (files, previews,
// thumbnails), side.rs (notes and activity).
mod items;
mod serve;
mod setup;
mod side;

use super::remote_ask::remote_routes;
use super::store::drive_of;
use crate::base::*;
use crate::shared::drive::DriveInfo;
pub(super) use serve::file_headers;

/// One request to /api/drive/…, as every route group gets it.
pub struct Ctx<'a> {
    pub req: &'a Rc<Req>,
    pub m: &'a str,
    pub route: &'a str,
    pub local: bool,
}
impl Ctx<'_> {
    /// The drive its ?drive= names.
    pub fn drive(&self) -> Res<DriveInfo> {
        drive_of(&self.req.q("drive"))
    }
}
/// String(v), as JavaScript writes a value.
pub fn string_of(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Array(a) => {
            a.iter().map(|x| if x.is_null() { String::new() } else { string_of(x) }).collect::<Vec<_>>().join(",")
        }
        Value::Object(_) => "[object Object]".into(),
        v => js::text(v),
    }
}
/// String(v || "")
pub fn text_or(v: &Value) -> String {
    if js::truthy(v) { string_of(v) } else { String::new() }
}
/// The items a request names (at most 500).
pub fn items(b: &Value) -> Vec<String> {
    b["items"].as_array().map(|a| a.iter().take(500).map(string_of).collect()).unwrap_or_default()
}
pub fn ok(v: &impl serde::Serialize) -> Handled {
    reply::reply(200, v)
}

/// /api/drive/…: None when it isn't one of them. `local`: the request is this computer's own page.
pub async fn handle_drive(req: &Rc<Req>, local: bool) -> Handled {
    let p = req.path().to_string();
    if !p.starts_with("/api/drive/") {
        return Ok(None);
    }
    let c = Ctx { req, m: req.method(), route: &p["/api/drive".len()..], local };
    let got = async {
        if let Some(r) = remote_routes(req, c.route).await? {
            return Ok(r);
        }
        if let Some(r) = setup::routes(&c).await? {
            return Ok(r);
        }
        if let Some(r) = items::routes(&c).await? {
            return Ok(r);
        }
        if let Some(r) = serve::routes(&c).await? {
            return Ok(r);
        }
        if let Some(r) = side::routes(&c).await? {
            return Ok(r);
        }
        Err(fail!(404; "Not found."))
    }
    .await;
    match got {
        Ok(r) => Ok(Some(r)),
        Err(e) => {
            let status = match e.status {
                Some(s) if [400, 403, 404, 409].contains(&s) => s,
                _ if e.is("PathError") => 400,
                _ if re!(r"no folder|already a drive|isn't set up|needs a name|isn't allowed|isn't there")
                    .is_match(&e.message) =>
                {
                    400
                }
                _ => 500,
            };
            if status == 500 {
                eprintln!("[drive] {}", e.message);
            }
            reply::reply(status, &json!({ "error": e.message }))
        }
    }
}
