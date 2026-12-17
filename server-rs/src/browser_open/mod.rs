// Stub: the functions of server/browser_open other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// Shows the window (or opens it): whether it could be put in front.
pub async fn open_on_windows(url: &str, own: &str) -> Res<bool> {
    todo!()
}
pub async fn close_own_window(own: &str) -> String {
    todo!()
}
