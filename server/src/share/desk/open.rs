// The desk itself, for one front (its process): its questions, and its uploads, which end with it (gone()).
use super::answer::answer;
use super::replace::{Update, Where, finish_update};
use super::reply::{Ask, Reply, json, no, refusal};
use super::targets::{update_to, upload_to};
use super::visitor::{UPDATE_MAX, url_of};
use crate::base::*;
use crate::drive::{NewEvent, TRASH, record_activity, resolve_dir};
use crate::share::etag::{asked_etag, etag_at};
use crate::share::uploads::*;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::path::Path;

thread_local! {
    static FRONTS: Cell<u64> = const { Cell::new(0) };
}
pub struct Desk {
    /// Which front this is (its uploads are dropped with it).
    pub from: u64,
    pub(super) uploads: RefCell<HashMap<String, Where>>,
    pub(super) files: RefCell<HashMap<u64, super::sent::OpenFile>>,
    pub(super) next_file: Cell<u64>,
}
pub enum Begun {
    Id { id: String, who: String },
    Refused(Reply),
}
pub fn open_desk() -> Rc<Desk> {
    FRONTS.set(FRONTS.get() + 1);
    Rc::new(Desk {
        from: FRONTS.get(),
        uploads: RefCell::default(),
        files: RefCell::default(),
        next_file: Cell::new(0),
    })
}
fn dir_of(p: &str) -> String {
    Path::new(p).parent().map(files::text).unwrap_or_default()
}
impl Desk {
    pub async fn ask(&self, a: &Ask) -> Reply {
        let who = RefCell::new(None);
        match answer(a, &url_of(a), &who).await {
            Ok(r) => r,
            Err(e) => refusal(&e, who.take().as_deref()),
        }
    }
    pub async fn begin(&self, a: &Ask, length: Option<&str>) -> Begun {
        let mut who = None;
        match self.begin_or_not(a, length, &mut who).await {
            Ok(b) => b,
            Err(e) => Begun::Refused(refusal(&e, who.as_deref())),
        }
    }
    async fn begin_or_not(&self, a: &Ask, length: Option<&str>, who: &mut Option<String>) -> Res<Begun> {
        if a.method == "PUT" {
            // A new version of a file: written beside the drive's trash (which no guest sees, on the same disk), then put
            // in the old one's place at the end, the old one going to the trash. Refused unless it's the version they read.
            let to = update_to(a, true).map_err(|(e, w)| {
                *who = w;
                e
            })?;
            *who = Some(to.who.clone());
            let asked = asked_etag(a.if_match.as_deref().unwrap_or(""));
            if asked.is_empty() {
                return Err(no(428, "Say which version you changed (If-Match)."));
            }
            if etag_at(&to.at.full).as_deref() != Some(asked.as_str()) {
                return Err(no(412, "The file was changed since you read it. Read it again."));
            }
            let bin = Path::new(&resolve_dir(&to.at.root, "")?).join(TRASH);
            std::fs::create_dir_all(&bin)?;
            let tmp = files::text(bin.join(format!(".saving-{}.json", js::uuid())));
            let (a2, full) = (a.clone(), to.at.full.clone());
            let still: Rc<dyn Fn() -> bool> = Rc::new(move || update_to(&a2, false).is_ok_and(|t| t.at.full == full));
            let opts = BeginOpts { into: Some(tmp.clone()), max: Some(UPDATE_MAX) };
            let dir = dir_of(&to.at.full);
            let id = begin_upload(&dir, &to.name, length, &to.quota, still.clone(), self.from, opts).await?;
            let update =
                Update { full: to.at.full.clone(), tmp, asked, root: to.at.root.clone(), at: to.at.at.clone(), still };
            let w = Where {
                drive: to.s.drive,
                rel: to.at.at,
                who: to.who.clone(),
                actor: to.actor,
                dir,
                update: Some(update),
            };
            self.uploads.borrow_mut().insert(id.clone(), w);
            return Ok(Begun::Id { id, who: to.who });
        }
        let to = upload_to(a, true).map_err(|(e, w)| {
            *who = w;
            e
        })?;
        *who = Some(to.who.clone());
        let (a2, full) = (a.clone(), to.at.full.clone());
        let still: Rc<dyn Fn() -> bool> = Rc::new(move || upload_to(&a2, false).is_ok_and(|t| t.at.full == full));
        let id = begin_upload(&to.at.full, &to.name, length, &to.quota, still, self.from, BeginOpts::default()).await?;
        let w = Where {
            drive: to.s.drive,
            rel: to.at.at,
            who: to.who.clone(),
            actor: to.actor,
            dir: to.at.full,
            update: None,
        };
        self.uploads.borrow_mut().insert(id.clone(), w);
        Ok(Begun::Id { id, who: to.who })
    }
    /// (Only its own uploads: the ids of another front's mean nothing here.)
    pub async fn piece(&self, id: &str, bytes: &[u8]) -> Res {
        if !self.uploads.borrow().contains_key(id) {
            return Err(no(400, "The upload stopped half-way."));
        }
        add_to_upload(id, bytes).await
    }
    pub async fn end(&self, id: &str) -> Reply {
        let to = self.uploads.borrow_mut().remove(id);
        let Some(to) = to else { return refusal(&no(400, "The upload stopped half-way."), None) };
        if let Some(u) = &to.update {
            return finish_update(id, &to, u).await;
        }
        match end_upload(id).await {
            Ok((name, size)) => {
                let rel = if to.rel.is_empty() { name.clone() } else { format!("{}/{name}", to.rel) };
                record_activity(NewEvent {
                    drive: to.drive,
                    rel,
                    who: Some(to.actor),
                    what: "upload".into(),
                    detail: None,
                });
                let etag = etag_at(&files::text(Path::new(&to.dir).join(&name)));
                json(200, json!({ "name": name, "size": size, "etag": etag }), Some(&to.who))
            }
            Err(e) => refusal(&e, Some(&to.who)),
        }
    }
    pub async fn drop_upload(&self, id: &str) {
        if self.uploads.borrow_mut().remove(id).is_some() {
            drop_upload(id.to_string()).await;
        }
    }
    /// One request, for the log.
    pub fn log(&self, who: Option<&str>, method: &str, address: &str, status: u16) {
        crate::share::log::log_access(who, method, address, status);
    }
    /// Its front has ended: what it handed over goes.
    pub async fn gone(&self) {
        self.uploads.borrow_mut().clear();
        self.files.borrow_mut().clear();
        drop_uploads(self.from).await;
    }
}
