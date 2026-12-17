// Where Archmarshal keeps its files: data/ next to the project (git-ignored), or PORTAL_DATA when it's set. A test
// gives its thread a data folder of its own (testing.rs): everyone asks `data()`, never DATA itself.
use crate::base::files;
use std::cell::RefCell;
use std::path::PathBuf;
use std::sync::LazyLock;

/// The data folder this program was started with.
pub static DATA: LazyLock<PathBuf> = LazyLock::new(|| {
    files::resolve(std::env::var_os("PORTAL_DATA").map_or_else(|| PathBuf::from("data"), PathBuf::from))
});
thread_local! {
    /// A test's own data folder, while it runs.
    pub(super) static OVERRIDE: RefCell<Option<PathBuf>> = const { RefCell::new(None) };
}
/// The data folder.
pub fn data() -> PathBuf {
    OVERRIDE.with_borrow(|o| o.clone()).unwrap_or_else(|| DATA.clone())
}
pub fn settings_file() -> PathBuf {
    data().join("settings.json")
}
pub fn chats_dir() -> PathBuf {
    data().join("chats")
}
/// A chat's file, or None when the id isn't one (so no path can be made of it).
pub fn chat_file(id: &str) -> Option<PathBuf> {
    re!(r"^[\w-]{6,40}$").is_match(id).then(|| chats_dir().join(format!("{id}.json")))
}
