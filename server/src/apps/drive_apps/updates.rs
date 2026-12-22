// Newer versions of the apps that came from a drive: each one's folder is looked at soon after the start and then
// every half hour. What's found is only shown (the "Update" beside the app); the person's click installs it.
use super::install::{Job, begin, job_of};
use super::known::{Place, by_id, by_url, known};
use super::package::{Package, read_package};
use crate::base::*;
use crate::shared::update::compare_versions;
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;

const EVERY_MS: u64 = 30 * 60_000;

/// What the page shows beside an app: the version there is, and how installing it goes.
#[derive(Clone, Debug, Serialize)]
pub struct AppUpdate {
    pub version: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub job: Option<Job>,
}
thread_local! {
    static NEWER: RefCell<HashMap<String, Package>> = RefCell::default();
}

/// Looks at every installed app's folder once.
pub async fn look() {
    for k in known() {
        // (A drive that can't be reached now: what was found before stays.)
        let Ok(p) = read_package(&k.place).await else { continue };
        note(&k.place, p);
    }
}
/// What a folder holds now: remembered when it's a newer version of the app that came from there.
pub fn note(at: &Place, p: Package) {
    let Some(k) = by_id(&p.id).filter(|k| k.place == *at) else { return };
    let newer = p.url == k.url && compare_versions(&p.version, &k.version) > 0.0;
    NEWER.with_borrow_mut(|n| if newer { n.insert(k.id, p) } else { n.remove(&k.id) });
}
pub fn start_looking() {
    go(async {
        sleep(20_000).await;
        loop {
            look().await;
            sleep(EVERY_MS).await;
        }
    });
}
/// The update for the app at an address, when there is one or it's being installed.
pub fn update_of(url: &str) -> Option<AppUpdate> {
    let id = by_url(url)?.id;
    let job = job_of(&id).filter(|j| !j.done || j.error.is_some());
    let newer = NEWER.with_borrow(|n| n.get(&id).map(|p| p.version.clone()));
    let version = newer.or_else(|| job.as_ref().filter(|j| !j.done).map(|j| j.version.clone()))?;
    Some(AppUpdate { version, job })
}
/// It's installed: nothing newer is known.
pub fn done(id: &str) {
    NEWER.with_borrow_mut(|n| n.remove(id));
}
/// The person clicked "Update": what's in the drive now is installed.
pub async fn begin_update(id: &str) -> Res {
    let Some(k) = by_id(id) else { return Err(fail!(400; "That app didn't come from a drive.")) };
    let p = read_package(&k.place).await?;
    if p.id != k.id || p.url != k.url {
        return Err(fail!(400; "The folder in the drive holds another app now."));
    }
    begin(k.place, p);
    Ok(())
}
