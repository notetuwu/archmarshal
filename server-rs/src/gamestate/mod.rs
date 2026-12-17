// Stub: the functions of server/gamestate other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default)]
pub struct GameMode {
    pub on: bool,
    pub name: String,
    pub anyway: bool,
}
pub fn game_mode() -> GameMode {
    todo!()
}
pub fn set_game_mode(m: GameMode) {
    todo!()
}
pub fn card_held() -> bool {
    todo!()
}
pub fn held_words(model: &str) -> String {
    todo!()
}
