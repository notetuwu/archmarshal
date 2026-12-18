// Which Biome formats a file: the folder's own (the program npm put in a node_modules for @biomejs/biome) or the
// downloaded one (the language servers' kit); the .prettierignore that counts; and the folders formatted in lately.
use super::common::within;
use crate::base::*;
use crate::code::editor::find::is_file;
use crate::code::editor::servers::{arch, biome, musl, platform};
use std::cell::RefCell;
use std::path::{Path, PathBuf};

/// A Biome: its program and its version.
#[derive(Clone, Debug)]
pub struct Biome {
    pub exe: PathBuf,
    pub version: Option<String>,
}
fn version_in(file: &Path) -> Option<String> {
    let v = files::read_json::<Value>(file)?;
    v.get("version").filter(|v| js::truthy(v)).map(js::text)
}
/// The folder's own Biome: its program for this system in a node_modules beside the file or in one of the folders
/// above it (as Node finds a package).
pub fn own_from(start: &Path) -> Option<Biome> {
    let pkg = format!("cli-{}-{}{}", platform(), arch(), musl());
    let dir =
        start.ancestors().map(|d| d.join("node_modules").join("@biomejs").join(&pkg)).find(|p| is_file(biome(p)))?;
    Some(Biome { exe: biome(&dir), version: version_in(&dir.join("package.json")) })
}
pub fn downloaded() -> Option<Biome> {
    let dir = crate::code::editor::find::kit_dir("biome");
    let exe = biome(&dir);
    is_file(&exe).then(|| Biome { exe, version: version_in(&dir.join("kit.json")) })
}
/// The .prettierignore that counts for a file: the nearest one above it, inside the folder.
pub fn ignore_for(root: &Path, file: &Path) -> Option<PathBuf> {
    let mut d = file.parent()?;
    while within(root, d) {
        let p = d.join(".prettierignore");
        if is_file(&p) {
            return Some(p);
        }
        match d.parent() {
            Some(up) if d != root => d = up,
            _ => break,
        }
    }
    None
}
thread_local! {
    /// The folders formatted in lately (for Settings to say whose Biome is used).
    pub static RECENT: RefCell<Vec<PathBuf>> = const { RefCell::new(Vec::new()) };
}
pub fn note_root(root: &Path) {
    RECENT.with_borrow_mut(|r| {
        r.retain(|x| x != root);
        r.insert(0, root.to_path_buf());
        r.truncate(5);
    });
}
