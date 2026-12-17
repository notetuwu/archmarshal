// Stub: the functions of server/desktop other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// The installed program (not a copy run from source).
pub fn packaged() -> bool {
    todo!()
}
/// The folder the program is in.
pub fn home() -> std::path::PathBuf {
    todo!()
}
pub fn version() -> String {
    todo!()
}
/// Work to do before the server ends.
pub fn on_shutdown(f: Rc<dyn Fn() -> Soon<()>>) {
    todo!()
}
pub async fn stop_server() {
    todo!()
}
/// The server listens on that port: noted, and the window opened.
pub fn started(at: u16) {
    todo!()
}
pub async fn handle_desktop(req: &Rc<Req>, local: bool) -> Handled {
    todo!()
}
pub async fn open_in_browser(url: &str) -> Res {
    todo!()
}
