// Stub: the functions of server/activity other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// Something for the page's windows over the activity stream. How many got it.
pub fn to_pages(ev: &Value) -> usize {
    todo!()
}
pub fn pages_open() -> usize {
    todo!()
}
/// Told when a page connects (again).
pub fn on_page_joins(f: Rc<dyn Fn()>) {
    todo!()
}
/// POST /api/share/activity, from the server of the app `app`. False: not an activity.
pub fn report(app: &str, body: &Value) -> bool {
    todo!()
}
pub fn activity_events(req: &Rc<Req>) -> Reply {
    todo!()
}
