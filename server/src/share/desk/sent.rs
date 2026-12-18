// What the front is handed of the disk, all read here on Archmarshal's side: a folder's list (what kept() leaves of
// it), a document's preview, the built page, and files, opened here and sent over the pipes in pieces as the front
// takes them (wire/). The front only ever has what the desk let it have for the request in hand.
use super::open::Desk;
use super::reply::{Ask, Reply, json, no};
use crate::base::*;
use crate::drive::{ListOpts, list, preview, resolve_dir};
use crate::share::access::{folder_in, in_link, kept};
use crate::share::etag::etag_at;
use crate::share::guest::files::{FILE_CSP, dist, ext_of, static_file, type_of};
use crate::share::limits::Gate;
use crate::share::wire::{Chan, Mux};
use std::path::Path;
use tokio::io::{AsyncReadExt, AsyncSeekExt};

thread_local! {
    /// Previews being made: two at once for all guests together, the rest wait. And folders being read: four (one of
    /// thousands of files is real work).
    static WORK: Rc<Gate> = Rc::new(Gate::new(2, 300));
    static READING: Rc<Gate> = Rc::new(Gate::new(4, 300));
}
/// Files one front may have open at once.
const FILES_MAX: usize = 256;
pub struct OpenFile {
    pub file: std::fs::File,
    pub size: u64,
}

impl Desk {
    /// A Reply that names something on the disk, as what the front is handed: the list or preview made here, a file
    /// opened here. Anything else as it is.
    pub async fn hand(&self, a: &Ask, r: Reply) -> Reply {
        match r {
            Reply::List { folder, rel, q, folders, upload, may, who, etags } => {
                let gate = READING.with(Rc::clone);
                let entries = gate.run(self.listed(a, &folder, &rel, &q, folders, etags)).await;
                match entries {
                    Ok(e) if folders => json(200, json!({ "children": e }), Some(&who)),
                    Ok(e) => json(200, json!({ "entries": e, "upload": upload, "may": may }), Some(&who)),
                    Err(e) => super::reply::refusal(&e, Some(&who)),
                }
            }
            Reply::Preview { full, who } => {
                let gate = WORK.with(Rc::clone);
                match gate.run(preview(&full)).await {
                    Ok(p) => json(200, json!(p), Some(&who)),
                    Err(e) if e.status.is_some() => super::reply::refusal(&e, Some(&who)),
                    Err(_) => json(200, json!({ "kind": "none" }), Some(&who)),
                }
            }
            Reply::File { full, download, who } => {
                // (A part of it when asked — a video seeks — and never a page: no scripts run from it.)
                let ext = ext_of(&full);
                let mut h = vec![
                    ("Content-Type".to_string(), type_of(&ext).unwrap_or("application/octet-stream").to_string()),
                    ("Cache-Control".into(), "no-store".into()),
                ];
                if let Some(e) = etag_at(&full) {
                    h.push(("ETag".into(), format!("\"{e}\"")));
                }
                h.push((
                    "Content-Security-Policy".into(),
                    if ext == ".pdf" { "frame-ancestors 'self'".into() } else { FILE_CSP.into() },
                ));
                if download {
                    let name = Path::new(&full).file_name().map(files::text).unwrap_or_default();
                    h.push((
                        "Content-Disposition".into(),
                        format!("attachment; filename*=UTF-8''{}", js::encode(&name)),
                    ));
                }
                self.file(&full, h, true, Some(who))
            }
            r => r,
        }
    }
    async fn listed(&self, a: &Ask, folder: &str, rel: &str, q: &str, folders: bool, etags: bool) -> Res<Vec<Value>> {
        let all = list(folder, rel, ListOpts { q: q.into(), ..Default::default() }).await?;
        let all: Vec<_> = all.into_iter().filter(|e| !folders || e.dir).collect();
        let names: Vec<(String, bool)> = all.iter().map(|e| (e.name.clone(), e.dir)).collect();
        let url = super::visitor::url_of(a);
        let (g, app) = super::visitor::visitor_of(a)?;
        let s = g.as_ref().and_then(|g| super::visitor::pick(g, app.as_ref(), &url));
        let (Some(g), Some(s)) = (g, s) else { return Err(no(404, "That isn't shared with you.")) };
        let dir_param = super::visitor::param(&url, "dir");
        let given = match &app {
            Some(app) => in_link(app, dir_param.as_deref())?,
            None => dir_param.unwrap_or_default(),
        };
        let keep = kept(&g, &s, &folder_in(&g, &s, &given)?, &names).await?;
        // (A link for apps keeps files in step: each file's version, etag.rs.)
        let dir = if etags { resolve_dir(folder, rel)? } else { String::new() };
        Ok(keep
            .into_iter()
            .filter_map(|i| all.get(i))
            .map(|e| {
                let mut v = json!(e);
                if etags && !e.dir {
                    v["etag"] = json!(etag_at(&files::text(Path::new(&dir).join(&e.name))).unwrap_or_default());
                }
                v
            })
            .collect())
    }
    /// The built guest page (or the one shown without it).
    pub fn page(&self) -> Vec<u8> {
        std::fs::read(dist().join("guest.html")).unwrap_or_else(|_| crate::share::page::NO_PAGE.as_bytes().to_vec())
    }
    /// A file of the built page.
    pub fn asset(&self, p: &str) -> Reply {
        match static_file(p) {
            Some((file, headers)) => self.file(&files::text(file), headers, false, None),
            None => json(404, json!({ "error": "Not found." }), None),
        }
    }
    /// A file opened for the front: one that can't be read (locked, not allowed, gone) is a plain refusal.
    fn file(&self, full: &str, headers: Vec<(String, String)>, ranges: bool, who: Option<String>) -> Reply {
        let opened = std::fs::File::open(full).map_err(|e| match crate::base::err::code(&e) {
            "ENOENT" | "ENOTDIR" => no(404, "That file isn't there."),
            "EISDIR" => no(400, "That isn't a file."),
            _ => no(403, "That file can't be read right now."),
        });
        let checked = opened.and_then(|f| match f.metadata() {
            Ok(m) if m.is_file() => Ok((f, m.len())),
            _ => Err(no(400, "That isn't a file.")),
        });
        let (file, size) = match checked {
            Ok(x) => x,
            Err(e) => return super::reply::refusal(&e, who.as_deref()),
        };
        if self.files.borrow().len() >= FILES_MAX {
            return json(429, json!({ "error": "Too many requests. Wait a minute." }), who.as_deref());
        }
        let id = self.next_file.get() + 1;
        self.next_file.set(id);
        self.files.borrow_mut().insert(id, OpenFile { file, size });
        Reply::Opened { id, size, headers, ranges, who }
    }
    /// Files handed over and not read yet (tests).
    #[cfg(test)]
    pub fn files_open(&self) -> usize {
        self.files.borrow().len()
    }
    /// The front no longer needs a file it was handed.
    pub fn close_file(&self, id: u64) {
        self.files.borrow_mut().remove(&id);
    }
    /// Sends bytes `start` to `end` (inclusive) of a file it was handed on channel `chan`, as the front takes them; the
    /// file is closed after. Nothing past the file's end, nothing of another's.
    pub fn read(&self, mux: &Rc<Mux>, id: u64, start: u64, end: u64, chan: Rc<Chan>) {
        let Some(f) = self.files.borrow_mut().remove(&id) else { return chan.cut(mux) };
        let end = end.min(f.size.saturating_sub(1));
        let mux = mux.clone();
        go(async move {
            let mut file = tokio::fs::File::from_std(f.file);
            if start > end || f.size == 0 || file.seek(std::io::SeekFrom::Start(start)).await.is_err() {
                return chan.cut(&mux);
            }
            let mut left = end - start + 1;
            while left > 0 {
                let mut buf = bytes::BytesMut::zeroed((left as usize).min(crate::share::wire::CHUNK));
                let Ok(n) = file.read(&mut buf).await else { return chan.cut(&mux) };
                if n == 0 {
                    return chan.cut(&mux); // (It got shorter meanwhile.)
                }
                buf.truncate(n);
                left -= n as u64;
                if !chan.send(&mux, buf.freeze()).await {
                    return;
                }
            }
            chan.shut(&mux);
            mux.forget(chan.id);
        });
    }
}
