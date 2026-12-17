// Stub: the functions of server/proxy other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub async fn proxy_port(app_url: &str) -> Res<u16> {
    todo!()
}
pub fn proxy_ports() -> Vec<u16> {
    todo!()
}
pub fn start_proxies(first: u16) {
    todo!()
}
pub fn drop_proxy(app_url: &str) {
    todo!()
}
