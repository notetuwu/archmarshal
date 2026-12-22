// Installing an app out of a drive, or its newer version: downloaded and unpacked beside the one that's there, which
// runs until then; then the old one is ended, the new one started, and asked who it is. One that doesn't start, or
// says it's something else, is taken back, and the old one started again. It runs in the background; the page looks.
use super::known::{Known, Place, by_id, dir_of, remember};
use super::package::{Package, command_in, program_of};
use super::running::{end_ours, stranger_at};
use super::unpack::{download, unpack};
use crate::apps::launch::{port_of, start_app};
use crate::apps::manifest_of;
use crate::base::*;
use crate::shared::types::{AppEntry, AppStart};
use crate::store::{read_settings, write_settings};
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::Path;

#[derive(Clone, Debug, Default, Serialize)]
pub struct Job {
    /// "download" (with `percent`), "unpack", "start".
    pub step: &'static str,
    pub percent: u64,
    pub version: String,
    pub done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}
thread_local! {
    static JOBS: RefCell<HashMap<String, Job>> = RefCell::default();
}
pub fn job_of(id: &str) -> Option<Job> {
    JOBS.with_borrow(|j| j.get(id).cloned())
}
/// The app is gone: what became of installing it isn't shown any more.
pub fn forget_job(id: &str) {
    JOBS.with_borrow_mut(|j| j.remove(id));
}
fn change(id: &str, f: impl FnOnce(&mut Job)) {
    JOBS.with_borrow_mut(|j| f(j.entry(id.into()).or_default()));
}

/// Installs it in the background (once at a time each).
pub fn begin(at: Place, p: Package) {
    if job_of(&p.id).is_some_and(|j| !j.done) {
        return;
    }
    JOBS.with_borrow_mut(|j| {
        j.insert(p.id.clone(), Job { step: "download", version: p.version.clone(), ..Job::default() })
    });
    go(async move {
        let r = work(&at, &p).await;
        change(&p.id, |j| {
            j.done = true;
            j.error = r.err().map(|e| e.message);
        });
    });
}

fn entry_of(url: &str) -> Option<AppEntry> {
    read_settings().apps.iter().find(|a| a.url == url).cloned()
}
/// Puts an app's entry into the list (None: takes it out).
fn put_entry(url: &str, entry: Option<AppEntry>) -> Res {
    let mut all = read_settings().apps.clone();
    match (all.iter_mut().find(|a| a.url == url), entry) {
        (Some(a), Some(e)) => *a = e,
        (None, Some(e)) => all.push(e),
        (_, None) => all.retain(|a| a.url != url),
    }
    write_settings(&json!({ "apps": all })).map(|_| ())
}

async fn work(at: &Place, p: &Package) -> Res {
    let (id, dir) = (p.id.as_str(), dir_of(&p.id));
    let other = manifest_of(&p.url, true).await.manifest.filter(|m| m.id != p.id);
    if let Some(m) = other {
        bail!("{} runs where {} would ({}), so it can't be installed.", m.name, p.name, p.url);
    }
    if let Some(name) = stranger_at(port_of(&p.url), &dir).await {
        bail!(
            "{name} is running where {} would ({}). Quit it first (its icon by the clock), then try again.",
            p.name,
            p.url
        );
    }
    std::fs::create_dir_all(&dir)?;
    let folder = format!("{}-{}", p.version, &p.sha256[..8]);
    let (zip, new) = (dir.join("download.zip"), dir.join(&folder));
    let old = by_id(id).and_then(|k| Some((k, entry_of(&p.url)?)));
    let again = old.as_ref().is_some_and(|(_, e)| e.start.as_ref().is_some_and(|s| Path::new(&s.cwd) == new));
    if again {
        bail!("That version is installed already.");
    }
    let got = async {
        download(&at.drive, &at.rel, p, &zip, |n| change(id, |j| j.percent = n)).await?;
        change(id, |j| j.step = "unpack");
        let (z, n) = (zip.clone(), new.clone());
        heavy(move || {
            // (Left over from a try that was cut off.)
            let _ = std::fs::remove_dir_all(&n);
            unpack(&z, &n)
        })
        .await??;
        if !new.join(program_of(&p.start)).is_file() {
            bail!("The app's zip doesn't hold the program its description starts ({}).", program_of(&p.start));
        }
        Ok(())
    }
    .await;
    let _ = std::fs::remove_file(&zip);
    if let Err(e) = got {
        let _ = heavy(move || std::fs::remove_dir_all(new)).await;
        return Err(e);
    }
    change(id, |j| j.step = "start");
    end_ours(&dir).await;
    let was = entry_of(&p.url);
    let start = AppStart { cwd: files::text(&new), command: command_in(&new, &p.start), auto: true };
    let auto = was.as_ref().and_then(|w| w.start.as_ref()).is_none_or(|s| s.auto);
    let base = was.clone().unwrap_or(AppEntry { url: p.url.clone(), enabled: true, ..AppEntry::default() });
    let entry = AppEntry { start: Some(AppStart { auto, ..start }), ..base };
    put_entry(&p.url, Some(entry.clone()))?;
    if let Err(e) = started(&entry, p).await {
        end_ours(&dir).await;
        put_entry(&p.url, was.clone())?;
        let _ = heavy(move || std::fs::remove_dir_all(new)).await;
        if let (Some(_), Some(was)) = (old, was) {
            let _ = start_app(&was).await;
            bail!("The new version didn't start, so the one before is back. ({})", e.message);
        }
        return Err(e);
    }
    remember(Known { id: id.into(), url: p.url.clone(), version: p.version.clone(), place: at.clone() })?;
    super::updates::done(id);
    // (The versions before go; one still held open goes with the next update.)
    let _ = heavy(move || {
        for e in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            if files::text(e.file_name()) != folder {
                let _ = std::fs::remove_dir_all(e.path());
            }
        }
    })
    .await;
    Ok(())
}
/// Starts it, and makes sure it's the app and the version its description says.
async fn started(entry: &AppEntry, p: &Package) -> Res {
    start_app(entry).await?;
    let Some(m) = manifest_of(&entry.url, true).await.manifest else { bail!("{} ended again.", p.name) };
    let version = m.version.clone().unwrap_or_default();
    if m.id != p.id || version != p.version {
        bail!("What started says it's {} {version}, not {} {}.", m.id, p.id, p.version);
    }
    Ok(())
}
