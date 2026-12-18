// Downloading the kits into data/lsp (fetch.rs, unpack.rs), removing them, and the list the page is shown.
use super::fetch::{NPM, PYPI, download, find};
use super::find::{kit_dir, kit_program, node, old_kit, own_in, ready};
use super::running::stop_kit;
use super::servers::{Kit, SERVERS, Server, kit, lsp_dir, server};
use super::unpack::unpack;
use crate::base::task::{Shared, shared};
use crate::base::*;
use crate::shared::editor::{LspList, LspServerInfo, LspSource};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::Path;

thread_local! {
    static INSTALLING: RefCell<HashMap<&'static str, Shared<()>>> = RefCell::default();
    static FAILED: RefCell<HashMap<&'static str, String>> = RefCell::default();
}
/// "typescript 7.0.1": a package and its version, as npm installed it in the folder.
pub fn version_in(dir: &Path, p: &str) -> String {
    let file = dir.join("node_modules").join(p).join("package.json");
    match files::read_json::<Value>(&file) {
        Some(v) => format!("{p} {}", v.get("version").map_or("undefined".into(), |v| js::text(v))),
        None => p.to_string(),
    }
}
/// "biome 2.6.11": a kit and the version downloaded (its kit.json; a kit npm installed has its package.json).
pub fn versions(k: &str) -> String {
    let dir = kit_dir(k);
    match files::read_json::<Value>(&dir.join("kit.json")) {
        Some(v) => format!("{k} {}", js::text(v.get("version").unwrap_or(&Value::Null))),
        None if dir.join("node_modules").join(k).is_dir() => version_in(&dir, k),
        None => k.to_string(),
    }
}
/// Said of a kit of old when there's no Node to run it.
pub const OLD: &str = "needs Node.js, which isn't on this computer's PATH.";
fn info(s: &'static Server, root: Option<&Path>) -> LspServerInfo {
    let own = own_in(s, root);
    let new = kit_program(s).is_some();
    let old = if new { None } else { old_kit(s) };
    let is_ready = ready(s, root);
    let failed = s.kit.and_then(failed);
    let missing = match (s.kit, old) {
        (None, _) if !is_ready => Some(format!("{} isn't on the PATH.", s.cmd.unwrap_or_default())),
        (Some(_), Some(o)) if own.is_none() && node().is_none() => Some(format!("{} {OLD}", o.pkg)),
        _ => None,
    };
    LspServerInfo {
        id: s.id.into(),
        name: s.name.into(),
        exts: s.exts.iter().map(|e| (*e).to_string()).collect(),
        source: if s.kit.is_some() { LspSource::Download } else { LspSource::Path },
        ready: is_ready,
        installing: s.kit.filter(|k| installing(k)).map(|_| true),
        error: failed.or(missing),
        what: match (own, s.kit) {
            (Some(_), _) => format!("the folder's own {}", version_in(root.unwrap_or(Path::new("")), "typescript")),
            (None, Some(k)) if new => versions(k),
            (None, Some(k)) => k.into(),
            (None, None) => s.cmd.unwrap_or_default().into(),
        },
        old: old.map(|o| version_in(&kit_dir(o.kit), o.pkg)),
        size: s.kit.map(|k| kit(k).size),
    }
}
pub fn list(root: Option<&Path>) -> LspList {
    LspList { servers: SERVERS.iter().map(|s| info(s, root)).collect(), npm: true }
}
/// The list as the page is sent it. (`npm`: a download can be installed; that needs no npm now, so it always can.)
pub fn list_json(root: Option<&Path>) -> Value {
    let l = list(root);
    json!({ "npm": l.npm, "servers": l.servers })
}

pub async fn install(id: &str) -> Res {
    let Some(k) = server(id).and_then(|s| s.kit) else {
        bail!(400; "That one isn't a download: install it yourself, so it's on the PATH.")
    };
    install_kit(k).await
}
/// Downloads a kit (asking again while it's under way waits for that one). How it went is in the list: its error,
/// or its version.
pub async fn install_kit(k: &'static str) -> Res {
    if let Some(was) = INSTALLING.with_borrow(|i| i.get(k).cloned()) {
        was.await;
        return Ok(());
    }
    FAILED.with_borrow_mut(|f| f.remove(k));
    let job = shared(async move {
        match fetch_kit(kit(k), NPM, PYPI).await {
            Ok(_) => forget_old(k).await,
            Err(e) => {
                FAILED.with_borrow_mut(|f| f.insert(k, format!("It couldn't be installed: {}", e.message)));
            }
        }
        INSTALLING.with_borrow_mut(|i| i.remove(k));
    });
    INSTALLING.with_borrow_mut(|i| i.insert(k, job.clone()));
    job.await;
    Ok(())
}
/// What npm installed before for the servers a kit now serves goes (and so does the Prettier it installed).
async fn forget_old(k: &str) {
    for o in SERVERS.iter().filter(|s| s.kit == Some(k)).filter_map(|s| s.old.as_ref()) {
        stop_kit(o.kit);
        let _ = remove_dir(&kit_dir(o.kit)).await;
    }
    if k == "biome" {
        let _ = std::fs::remove_dir_all(crate::store::data().join("prettier"));
    }
}
pub fn failed(k: &str) -> Option<String> {
    FAILED.with_borrow(|f| f.get(k).cloned())
}
pub fn installing(k: &str) -> bool {
    INSTALLING.with_borrow(|i| i.contains_key(k))
}
/// Fetches the newest version from the registries (`npm`, `pypi`: their addresses) and puts it in the kit's folder,
/// in place of what was there; the version.
pub async fn fetch_kit(k: &'static Kit, npm: &str, pypi: &str) -> Res<String> {
    let found = find(k, npm, pypi).await?;
    let lsp = lsp_dir();
    std::fs::create_dir_all(&lsp)?;
    let (file, part) = (lsp.join(format!("{}.download", k.id)), lsp.join(format!("{}.part", k.id)));
    let _ = std::fs::remove_dir_all(&part);
    download(&found, &file).await?;
    let (f, p) = (file.clone(), part.clone());
    let kept = heavy(move || unpack(k, &f, &p)).await;
    let _ = std::fs::remove_file(&file);
    let done = kept.and_then(|r| r).and_then(|_| {
        let about = json!({ "name": found.name, "version": found.version });
        std::fs::write(part.join("kit.json"), js::json2(&about))?;
        if !(k.program)(&part).is_file() {
            bail!("The package had no program for this system in it.");
        }
        Ok(())
    });
    if let Err(e) = done {
        let _ = std::fs::remove_dir_all(&part);
        return Err(e);
    }
    stop_kit(k.id);
    remove_dir(&kit_dir(k.id)).await?;
    std::fs::rename(&part, kit_dir(k.id))?;
    Ok(found.version)
}
/// Removes a folder; a program in it that was just stopped may hold it a moment longer (Windows).
async fn remove_dir(dir: &Path) -> Res {
    let mut tries = 0;
    loop {
        match std::fs::remove_dir_all(dir) {
            Ok(()) => return Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) if tries >= 20 => return Err(e.into()),
            Err(_) => tries += 1,
        }
        sleep(150).await;
    }
}
/// Removes what was downloaded for a server: its kit, and the one of old npm installed.
pub async fn remove(id: &str) -> Res {
    let Some(k) = server(id).and_then(|s| s.kit) else {
        bail!(400; "That one isn't a download: it's a program of your own.")
    };
    remove_kit(k).await?;
    if let Some(o) = server(id).and_then(|s| s.old.as_ref()) {
        stop_kit(o.kit);
        remove_dir(&kit_dir(o.kit)).await?;
    }
    Ok(())
}
pub async fn remove_kit(k: &str) -> Res {
    if installing(k) {
        bail!(409; "It's being installed right now.");
    }
    stop_kit(k);
    remove_dir(&kit_dir(k)).await?;
    FAILED.with_borrow_mut(|f| f.remove(k));
    Ok(())
}
