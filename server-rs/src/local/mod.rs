// Stub: the functions of server/local other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// A model that's loaded on this computer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Loaded {
    pub provider_id: String,
    pub provider: String,
    pub model: String,
}
/// GET /api/share/models, for an app.
pub async fn models_for_app() -> Value {
    todo!()
}
pub async fn ready_request(b: &Value, signal: &Signal) -> Res {
    todo!()
}
/// The answer with "thinking".
pub async fn chat_for_app(b: &Value, signal: &Signal) -> Res<Value> {
    todo!()
}
pub async fn loaded_local() -> Vec<Loaded> {
    todo!()
}
/// Who uses it ("": nobody).
pub async fn in_use(l: &Loaded) -> String {
    todo!()
}
pub async fn unload(l: &Loaded) -> Res {
    todo!()
}
/// Makes room on the graphics card. Fails with the kind "LocalBusy" when another is at work.
pub async fn room_for(provider: &Provider, model: &str, auto: bool) -> Res {
    todo!()
}
pub async fn room_for_strata() -> Res {
    todo!()
}
