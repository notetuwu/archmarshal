// Stub: the functions of server/apps other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

/// What a tool run is given.
#[derive(Clone)]
pub struct RunContext {
    /// The app protocol's ToolContext, as it's sent to the app.
    pub context: ToolContext,
    pub signal: Signal,
    pub status: Rc<dyn Fn(&str)>,
    pub ask: Option<AskPerson>,
}
/// Asks the person in the chat; true when they said yes.
pub type AskPerson = Rc<dyn Fn(String) -> Soon<Res<bool>>>;
#[derive(Clone, Debug, Default)]
pub struct ToolDone {
    pub result: ToolResult,
    pub made: Option<Made>,
    pub pictures: Vec<Picture>,
}
pub type RunTool = Rc<dyn Fn(Map<String, Value>, RunContext) -> Soon<Res<ToolDone>>>;
/// What's said aloud before a tool runs, from its arguments.
pub type Saying = Rc<dyn Fn(&Map<String, Value>) -> String>;
#[derive(Clone)]
pub struct LiveTool {
    pub name: String,
    pub label: String,
    pub description: String,
    pub parameters: Value,
    pub hidden: bool,
    pub listed: Option<bool>,
    pub saying: Option<Saying>,
    pub run: RunTool,
}
#[derive(Clone)]
pub struct LiveApp {
    pub id: String,
    pub name: String,
    pub description: String,
    pub icon: String,
    pub guide: String,
    pub built_in: bool,
    pub url: String,
    pub page: String,
    pub version: String,
    pub enabled: bool,
    pub running: bool,
    pub problem: String,
    pub wants: Vec<String>,
    pub restart: bool,
    pub examples: Vec<String>,
    pub grants: Grants,
    pub launch: Option<Launch>,
    /// Which models are offered it (none: all).
    pub offered_to: Option<Rc<dyn Fn(&Provider) -> bool>>,
    pub tools: Rc<Vec<LiveTool>>,
}
#[derive(Clone, Debug, Serialize)]
pub struct Started {
    pub ok: bool,
    pub version: String,
    /// False: it was running already.
    pub started: bool,
}
#[derive(Clone, Debug, Serialize)]
pub struct Restarted {
    pub ok: bool,
    pub rebuilt: bool,
    pub version: String,
}
#[derive(Clone, Debug, Default)]
pub struct Looked {
    pub manifest: Option<Rc<Manifest>>,
    pub problem: String,
}
/// The catalog as the page and the chat's tools see it (catalog.ts's view).
pub async fn catalog_view() -> Value {
    todo!()
}
/// The catalog's entry of that id, as catalog.ts has it.
pub fn catalog_entry(id: &str) -> Option<Value> {
    todo!()
}
pub fn catalog_install(id: &str) -> Res {
    todo!()
}
pub async fn handle_catalog(req: &Rc<Req>) -> Handled {
    todo!()
}
pub async fn find_apps() -> Vec<(String, Rc<Manifest>)> {
    todo!()
}
pub async fn start_app(entry: &AppEntry) -> Res<Started> {
    todo!()
}
pub fn start_apps_marked() {
    todo!()
}
/// Mail as a built-in app, for this kind of chat.
pub fn mail_app(kind: crate::own::Kind) -> LiveApp {
    todo!()
}
pub fn forget(url: &str) {
    todo!()
}
pub async fn manifest_of(url: &str, fresh: bool) -> Looked {
    todo!()
}
pub async fn restart_app(url: &str, name: &str) -> Res<Restarted> {
    todo!()
}
pub async fn live_apps() -> Vec<LiveApp> {
    todo!()
}
