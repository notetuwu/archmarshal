// The apps installed from a drive, kept in data/drive-apps.json: which folder of which drive each came from, and its
// version. An update is only ever taken from that same folder.
use crate::base::*;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// A folder of a drive.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Place {
    pub drive: String,
    pub rel: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Known {
    pub id: String,
    pub url: String,
    pub version: String,
    pub place: Place,
}

fn file() -> PathBuf {
    crate::store::data().join("drive-apps.json")
}
/// Where the apps are kept.
pub fn root() -> PathBuf {
    files::resolve(crate::store::data()).join("drive-apps")
}
/// Where an app's versions are unpacked, a folder each. (`id` is a manifest's: letters, digits and _.)
pub fn dir_of(id: &str) -> PathBuf {
    root().join(id)
}
/// Those still in the list of apps (one taken out there isn't installed any more).
pub fn known() -> Vec<Known> {
    let apps = crate::store::read_settings();
    let all: Vec<Known> = files::read_json(&file()).unwrap_or_default();
    all.into_iter().filter(|k| apps.apps.iter().any(|a| a.url == k.url)).collect()
}
pub fn by_id(id: &str) -> Option<Known> {
    known().into_iter().find(|k| k.id == id)
}
/// (Also one that isn't in the list any more: it was just taken out.)
pub fn by_url(url: &str) -> Option<Known> {
    let all: Vec<Known> = files::read_json(&file()).unwrap_or_default();
    all.into_iter().find(|k| k.url == url)
}
pub fn forget(id: &str) -> Res {
    let mut all: Vec<Known> = files::read_json(&file()).unwrap_or_default();
    all.retain(|k| k.id != id);
    files::write_whole(&file(), js::json2(&all).as_bytes())
}
pub fn remember(k: Known) -> Res {
    let mut all: Vec<Known> = files::read_json(&file()).unwrap_or_default();
    all.retain(|x| x.id != k.id && x.url != k.url);
    all.push(k);
    files::write_whole(&file(), js::json2(&all).as_bytes())
}
