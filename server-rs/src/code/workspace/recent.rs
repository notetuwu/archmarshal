// The folders used lately, for the folder picker.
use super::common::*;
use crate::store;
use std::path::PathBuf;

fn recent_file() -> PathBuf {
    store::data().join("code").join("folders.json")
}
fn read_recent() -> Vec<String> {
    let Some(serde_json::Value::Array(list)) = crate::base::files::read_json(&recent_file()) else { return vec![] };
    list.into_iter().filter_map(|x| x.as_str().filter(|s| !s.is_empty()).map(str::to_string)).collect()
}
/// A folder was used for code mode: it goes to the top of the recent ones.
pub fn used_folder(folder: &str) {
    if !is_absolute(folder) {
        return;
    }
    let full = resolve(folder);
    let mut list = vec![full.clone()];
    list.extend(read_recent().into_iter().filter(|f| fold(f) != fold(&full)));
    list.truncate(8);
    let file = recent_file();
    if let Some(d) = file.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    // (Not written: next time.)
    let _ = std::fs::write(&file, crate::base::js::json2(&list));
}
/// The last folders used, newest first: those that are still there.
pub fn recent_folders() -> Vec<String> {
    read_recent().into_iter().filter(|f| is_dir(f)).take(8).collect()
}
