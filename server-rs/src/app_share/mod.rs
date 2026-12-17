// Stub: the functions of server/app_share other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

// server/share.ts: what an added app gets of the portal's keys and models (not the sharing of folders, `share`).
/// The headers a request to an app carries: the portal's address and the app's token.
pub fn headers_for(url: &str) -> Vec<(&'static str, String)> {
    todo!()
}
/// The app whose token a request carries.
pub fn app_of(authorization: &str) -> Option<AppEntry> {
    todo!()
}
/// How a thinking level is named to apps.
pub fn app_level(e: StrataEffort) -> &'static str {
    todo!()
}
/// What the app may use, as GET /api/share answers.
pub fn shared_ai(app: &AppEntry) -> Value {
    todo!()
}
