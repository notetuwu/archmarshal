// Stub: the functions of server/speech other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// Sound made of text.
#[derive(Clone, Debug, Default)]
pub struct Sound {
    pub pcm: Vec<f32>,
    pub rate: u32,
    pub ms: i64,
}
pub async fn handle_speech(req: &Rc<Req>) -> Handled {
    todo!()
}
