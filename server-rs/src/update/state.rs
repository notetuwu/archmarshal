// What updates hold while the server runs: the last check's answer and why it failed, GitHub's ETag and its wait, the
// check under way, the install's progress, and the version an update came from. Set up on first use (`begin`).
use crate::base::task::Shared;
use crate::shared::update::{UpdateInfo, UpdateStatus};
use serde_json::Value;
use std::cell::{Cell, RefCell};

thread_local! {
    pub static INFO: RefCell<Option<UpdateInfo>> = const { RefCell::new(None) };
    pub static ERROR: RefCell<String> = const { RefCell::new(String::new()) };
    /// When GitHub was last asked (ms).
    pub static ASKED: Cell<i64> = const { Cell::new(0) };
    pub static ETAG: RefCell<String> = const { RefCell::new(String::new()) };
    pub static LAST_BODY: RefCell<Option<Value>> = const { RefCell::new(None) };
    pub static WAIT_UNTIL: Cell<i64> = const { Cell::new(0) };
    pub static IN_FLIGHT: RefCell<Option<Shared<Option<UpdateInfo>>>> = const { RefCell::new(None) };
    pub static STATUS: RefCell<UpdateStatus> = RefCell::new(UpdateStatus::default());
    /// The first start of a newer version: the version before, until the page has shown what's new.
    pub static UPDATED_FROM: RefCell<Option<String>> = const { RefCell::new(None) };
    /// Whether what was done when the module was loaded in the TypeScript has been done.
    pub static BEGUN: Cell<bool> = const { Cell::new(false) };
    /// Tests: what the desktop and the environment would say.
    #[cfg(test)]
    pub static FAKE: RefCell<Option<Fake>> = const { RefCell::new(None) };
}

#[cfg(test)]
#[derive(Clone, Default)]
pub struct Fake {
    pub packaged: bool,
    pub home: std::path::PathBuf,
    pub version: String,
    pub url: String,
}
