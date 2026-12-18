// The downloaded Biome (the language servers' kit, so CSS, HTML and JSON get it too): installing it, removing it, and
// what the page is told of the Biomes there are.
use super::which::{RECENT, downloaded, own_from};
use crate::base::*;
use crate::code::editor::find::is_dir;
use crate::code::editor::install::{failed, install_kit, installing, remove_kit};
use std::path::Path;

/// What the page is told (FormatInfo): it can be downloaded (`npm`, a name of old: it needs no npm now); the download;
/// the folder's own (for `root`, when asked with one: its version, or null); the folders formatted in lately and
/// their own's version.
pub fn info(root: Option<&Path>) -> Value {
    let mut download = Map::new();
    let got = downloaded();
    download.insert("ready".into(), got.is_some().into());
    if let Some(v) = got.and_then(|b| b.version) {
        download.insert("version".into(), v.into());
    }
    if installing("biome") {
        download.insert("installing".into(), true.into());
    } else if let Some(e) = failed("biome") {
        download.insert("error".into(), e.into());
    }
    download.insert("size".into(), 37.into());
    let own = |r: &Path| own_from(r).map(|b| b.version.unwrap_or_default());
    let mut out = Map::new();
    out.insert("npm".into(), true.into());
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
    install_kit("biome").await
}
/// Removes the downloaded Biome, and the Prettier npm installed before (data/prettier), when it's still there.
pub async fn remove() -> Res {
    remove_kit("biome").await?;
    let old = crate::store::data().join("prettier");
    if let Err(e) = std::fs::remove_dir_all(old)
        && e.kind() != std::io::ErrorKind::NotFound
    {
        return Err(e.into());
    }
    Ok(())
}
