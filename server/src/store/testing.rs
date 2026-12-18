// A data folder of a test's own: `let _data = store::testing::folder();` and, for as long as it's kept, this thread's
// `store::data()` is a new empty folder, removed again when it's dropped.
use super::paths::OVERRIDE;
use std::path::{Path, PathBuf};

pub struct Folder {
    dir: tempfile::TempDir,
    was: Option<PathBuf>,
}
impl Folder {
    pub fn path(&self) -> &Path {
        self.dir.path()
    }
}
/// A new empty data folder for this thread (this test), until the answer is dropped.
pub fn folder() -> Folder {
    let dir = tempfile::Builder::new().prefix("archmarshal-test-").tempdir().expect("a temporary folder");
    let was = OVERRIDE.with_borrow_mut(|o| o.replace(dir.path().to_path_buf()));
    super::settings::forget();
    super::chat_index::forget();
    Folder { dir, was }
}
impl Drop for Folder {
    fn drop(&mut self) {
        let was = self.was.take();
        OVERRIDE.set(was);
        super::settings::forget();
        super::chat_index::forget();
    }
}

/// Tests that point the stand-in Tailscale at their state through FAKE_TS take turns: the variable is the whole process.
pub fn fake_ts_turn() -> std::sync::MutexGuard<'static, ()> {
    static TURN: std::sync::Mutex<()> = std::sync::Mutex::new(());
    TURN.lock().unwrap_or_else(|e| e.into_inner())
}
