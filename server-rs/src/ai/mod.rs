// Stub: the functions of server/ai other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// A delta of text as it's written.
pub type OnText = Rc<dyn Fn(&str)>;
#[derive(Clone, Debug, Default)]
pub struct ToolDef {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}
#[derive(Clone, Debug, Default)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub args: Map<String, Value>,
}
#[derive(Clone, Debug, Default)]
pub struct Answer {
    pub text: String,
    pub tool_calls: Vec<ToolCall>,
}
/// What a model is asked.
#[derive(Clone)]
pub struct Ask {
    pub provider: Provider,
    pub model: String,
    pub messages: Rc<Vec<ModelMessage>>,
    pub tools: Rc<Vec<ToolDef>>,
    pub signal: Signal,
    pub on_text: OnText,
    pub on_thinking: OnText,
    pub no_think: bool,
    pub level: Option<StrataEffort>,
    pub most: Option<i64>,
}
impl Ask {
    /// A question without tools, whose words nobody waits for.
    pub fn plain(provider: Provider, model: &str, messages: Vec<ModelMessage>, signal: Signal) -> Ask {
        Ask {
            provider,
            model: model.into(),
            messages: Rc::new(messages),
            tools: Rc::default(),
            signal,
            on_text: Rc::new(|_| {}),
            on_thinking: Rc::new(|_| {}),
            no_think: false,
            level: None,
            most: None,
        }
    }
}
/// A model as chats name it ("<provider id>::<model>"), found.
#[derive(Clone, Debug)]
pub struct Found {
    pub provider: Provider,
    pub model: String,
}
/// Asks a model. Fails with kind "NoToolsError" when it can't use the tools it was given.
pub async fn ask_model(a: Ask) -> Res<Answer> {
    todo!()
}
pub async fn list_models() -> ModelList {
    todo!()
}
pub async fn key_models(id: CloudId) -> Res<Vec<String>> {
    todo!()
}
/// Local model servers on their usual ports: id, name, address.
pub fn known_local() -> &'static [(&'static str, &'static str, &'static str)] {
    todo!()
}
pub fn is_local_url(u: &str) -> bool {
    todo!()
}
pub fn providers() -> Vec<Provider> {
    todo!()
}
pub fn find_model(id: &str) -> Option<Found> {
    todo!()
}
/// The lines of an answer as they come (the TypeScript's `lines(res)`).
pub fn lines(res: reqwest::Response) -> futures_util::stream::LocalBoxStream<'static, Res<String>> {
    todo!()
}
