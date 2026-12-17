// Which Prettier formats a file: the folder's own (found as Node finds a package) or the downloaded one; the
// .prettierignore that counts; and the folders formatted in lately.
use super::common::{dir, within};
use crate::base::*;
use crate::code::editor::find::is_file;
use std::cell::RefCell;
use std::path::{Path, PathBuf};

pub fn version_of(pkg: &Path) -> Option<String> {
    let v = files::read_json::<Value>(&pkg.join("package.json"))?;
    v.get("version").filter(|v| js::truthy(v)).map(js::text)
}
/// The folder's own Prettier: in a node_modules beside the file or in one of the folders above it (as Node finds a
/// package), the package's folder.
pub fn own_from(start: &Path) -> Option<PathBuf> {
    start.ancestors().map(|d| d.join("node_modules").join("prettier")).find(|p| is_file(p.join("package.json")))
}
pub fn downloaded() -> Option<PathBuf> {
    let pkg = dir().join("node_modules").join("prettier");
    is_file(pkg.join("package.json")).then_some(pkg)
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
    /// The folders formatted in lately (for Settings to say whose Prettier is used): where a folder's own Prettier
    /// is, or the folder itself when it has none.
    pub static RECENT: RefCell<Vec<PathBuf>> = const { RefCell::new(Vec::new()) };
}
pub fn note_root(root: &Path) {
    RECENT.with_borrow_mut(|r| {
        r.retain(|x| x != root);
        r.insert(0, root.to_path_buf());
        r.truncate(5);
    });
}
