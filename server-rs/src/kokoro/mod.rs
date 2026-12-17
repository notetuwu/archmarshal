// Stub: the functions of server/kokoro other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

pub const KOKORO_DEFAULT: &str = "bm_george";
#[derive(Clone, Debug, Serialize)]
pub struct KokoroVoice {
    pub id: &'static str,
    pub name: &'static str,
    pub accent: &'static str,
    pub gender: &'static str,
}
pub fn kokoro_voices() -> &'static [KokoroVoice] {
    todo!()
}
pub fn is_kokoro_voice(v: &str) -> bool {
    todo!()
}
pub fn kokoro_size() -> i64 {
    todo!()
}
pub fn kokoro_here() -> bool {
    todo!()
}
pub async fn fetch_kokoro(d: Rc<std::cell::RefCell<crate::voice::Download>>, signal: &Signal) -> Res {
    todo!()
}
pub fn remove_kokoro() -> Res {
    todo!()
}
pub fn let_go_kokoro() {
    todo!()
}
pub fn kokoro_busy() -> bool {
    todo!()
}
pub async fn kokoro_say(text: &str, voice: &str, speed: f32) -> Res<crate::speech::Sound> {
    todo!()
}
