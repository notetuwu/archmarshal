// Stub: the functions of server/talk other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// Conversation mode: what its turn brings.
#[derive(Clone, Debug, Default)]
pub struct TalkTurn {
    pub work: String,
    pub news: Option<String>,
    pub manner: Option<MannerTurn>,
    pub think: Option<bool>,
    pub most: Option<i64>,
    pub just: Option<bool>,
}
pub fn talk_app(conductor: &str, t: &TalkTurn) -> crate::apps::LiveApp {
    todo!()
}
pub async fn handle_talk(req: &Rc<Req>) -> Handled {
    todo!()
}
pub fn talk_logged(b: &Value) {
    todo!()
}
pub fn talk_system(me: &Chat, t: &TalkTurn, apps: Option<&[crate::apps::LiveApp]>) -> String {
    todo!()
}
pub fn asking_of(task: &Chat) -> Option<CodeStep> {
    todo!()
}
pub fn ask_words(s: &CodeStep) -> String {
    todo!()
}
pub fn tasks_now(me: &Chat) -> String {
    todo!()
}
pub fn tuck(apps: Vec<crate::apps::LiveApp>) -> Vec<crate::apps::LiveApp> {
    todo!()
}
pub fn talk_of(b: &Value) -> Option<TalkTurn> {
    todo!()
}
