// The downloaded Prettier: installing it with npm, removing it, and what the page is told of the Prettiers there are.
use super::common::dir;
use super::which::{RECENT, downloaded, own_from, version_of};
use super::workers::{WORKERS, end};
use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::code::editor::find::is_dir;
use crate::code::editor::install::{NO_NPM, npm_install};
use crate::code::editor::npm;
use std::cell::RefCell;
use std::path::Path;

thread_local! {
    static INSTALLING: RefCell<Option<Shared<()>>> = const { RefCell::new(None) };
    static FAILED: RefCell<String> = const { RefCell::new(String::new()) };
}
fn installing() -> bool {
    INSTALLING.with_borrow(Option::is_some)
}

/// What the page is told of the Prettiers there are (FormatInfo): npm can be run; the download; the folder's own
/// (for `root`, when asked with one: its version, or null); the folders formatted in lately and their own's version.
pub fn info(root: Option<&Path>) -> Value {
    let pkg = downloaded();
    let mut download = Map::new();
    download.insert("ready".into(), pkg.is_some().into());
    if let Some(v) = pkg.as_deref().and_then(version_of) {
        download.insert("version".into(), v.into());
    }
    let failed = FAILED.with_borrow(Clone::clone);
    if installing() {
        download.insert("installing".into(), true.into());
    } else if !failed.is_empty() {
        download.insert("error".into(), failed.into());
    }
    download.insert("size".into(), 8.into());
    let own = |r: &Path| own_from(r).and_then(|p| version_of(&p));
    let mut out = Map::new();
    out.insert("npm".into(), npm().is_some().into());
    out.insert("download".into(), Value::Object(download));
    if let Some(r) = root {
        out.insert("own".into(), json!(own(r)));
    }
    let recent = RECENT.with_borrow(Clone::clone);
    let folders: Vec<Value> =
        recent.iter().filter(|r| is_dir(r)).map(|r| json!({ "root": files::text(r), "own": own(r) })).collect();
    out.insert("folders".into(), folders.into());
    Value::Object(out)
}
pub async fn install() -> Res {
    let Some(npm) = npm() else { return Err(fail!(400; "{NO_NPM}")) };
    if let Some(was) = INSTALLING.with_borrow(Clone::clone) {
        was.await;
        return Ok(());
    }
    FAILED.set(String::new());
    let job = shared(async move {
        let pkgs = ["prettier@latest".to_string()];
        let what = "Prettier, for Archmarshal's code editor";
        if let Err(e) = npm_install(&npm, &dir(), "archmarshal-prettier", what, &pkgs).await {
            FAILED.set(format!("It couldn't be installed: {}", e.message));
        }
        INSTALLING.set(None);
    });
    INSTALLING.set(Some(job.clone()));
    job.await;
    Ok(())
}
pub fn remove() -> Res {
    if installing() {
        bail!(409; "It's being installed right now.");
    }
    let pkg = files::text(dir().join("node_modules").join("prettier"));
    let of: Vec<_> = WORKERS.with_borrow(|all| {
        all.values().filter(|w| w.key.starts_with(&format!("{pkg}@"))).cloned().collect()
    });
    for w in &of {
        end(w, "It was removed.");
    }
    if let Err(e) = std::fs::remove_dir_all(dir().join("node_modules"))
        && e.kind() != std::io::ErrorKind::NotFound
    {
        return Err(e.into());
    }
    FAILED.set(String::new());
    Ok(())
}
