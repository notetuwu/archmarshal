// The apps the portal knows: the ones added by their address (Settings → Apps), which speak the app protocol
// (shared/protocol/), and the ones that are part of the portal (mail, drive, web, skills). An added app is asked for
// its manifest; its tools are then called over HTTP, with the portal's address and that app's own token on every
// request (app_share).
// Parts: manifests.rs (asking an app who it is), registry.rs (the list, calling a tool, restarting), launch.rs
// (finding and starting apps), catalog.rs (installing from GitHub), drive_apps/ (installing
// from a drive), drive.rs, web.rs, skills.rs with
// skills_search.rs, and mail/.
use crate::base::*;
use crate::shared::protocol::*;
use crate::shared::types::*;
use serde::Serialize;

mod call;
mod catalog;
mod catalog_list;
mod drive;
mod drive_apps;
mod find;
mod launch;
pub mod mail;
mod manifests;
mod registry;
mod skills;
mod skills_search;
mod web;

pub use catalog::{catalog_entry, catalog_install, catalog_view, handle_catalog};
pub use drive_apps::{AppUpdate, handle_drive_apps, removed as removed_app, start_looking, update_of};
pub use find::find_apps;
pub use launch::{start_app, start_apps_marked};
pub use mail::mail_app;
pub use manifests::{forget, manifest_of};
pub use registry::{live_apps, restart_app};

/// What a tool run is given.
#[derive(Clone)]
pub struct RunContext {
    /// The app protocol's ToolContext, as it's sent to the app.
    pub context: ToolContext,
    pub signal: Signal,
    /// A line under the tool while it runs ("Checking the roads…").
    pub status: Rc<dyn Fn(&str)>,
    /// Asks the person for their OK in the chat and waits for it (a turn of a plain chat; own/tools).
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
impl From<ToolResult> for ToolDone {
    fn from(result: ToolResult) -> ToolDone {
        ToolDone { result, ..ToolDone::default() }
    }
}
pub type RunTool = Rc<dyn Fn(Map<String, Value>, RunContext) -> Soon<Res<ToolDone>>>;
/// What's said aloud before a tool runs, from its arguments.
pub type Saying = Rc<dyn Fn(&Map<String, Value>) -> String>;
#[derive(Clone)]
pub struct LiveTool {
    /// As the model sees it: "<app id>_<tool>".
    pub name: String,
    pub label: String,
    pub description: String,
    pub parameters: Value,
    /// Only for buttons on cards, never offered to the model.
    pub hidden: bool,
    /// Only named to the model, which looks it up when it needs it (conversation mode).
    pub listed: Option<bool>,
    /// What conversation mode says aloud when the model calls it without a word first (unset: the label).
    pub saying: Option<Saying>,
    pub run: RunTool,
}
#[derive(Clone)]
pub struct LiveApp {
    pub id: String,
    pub name: String,
    pub description: String,
    pub icon: String,
    /// A line or two for the model on when to use this app's tools.
    pub guide: String,
    pub built_in: bool,
    /// Where its server answers ("" for one that's part of the portal).
    pub url: String,
    /// The path of its page, when it has one to show.
    pub page: String,
    pub version: String,
    pub enabled: bool,
    /// It can be used right now; `problem` says why not.
    pub running: bool,
    pub problem: String,
    pub wants: Vec<String>,
    /// It can restart itself when asked (the Restart button).
    pub restart: bool,
    /// Things to ask, offered under the message box of a new chat.
    pub examples: Vec<String>,
    pub grants: Grants,
    /// How the app says it was started (its manifest).
    pub launch: Option<Launch>,
    /// Which models are offered it (none: all). Mail is only for models on this computer, unless allowed.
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

/// A part of the portal: on, with no page and nothing granted (what drive, web, skills and mail share).
pub(crate) fn built_in(id: &str, name: &str, description: &str, icon: &str, tools: Vec<LiveTool>) -> LiveApp {
    LiveApp {
        id: id.into(),
        name: name.into(),
        description: description.into(),
        icon: icon.into(),
        guide: String::new(),
        built_in: true,
        url: String::new(),
        page: String::new(),
        version: String::new(),
        enabled: true,
        running: true,
        problem: String::new(),
        wants: vec![],
        restart: false,
        examples: vec![],
        grants: Grants::default(),
        launch: None,
        offered_to: None,
        tools: Rc::new(tools),
    }
}
/// A tool of the portal's own: its run from an async function of the arguments and the context.
pub(crate) fn tool<F, Fut>(
    name: &str,
    label: &str,
    hidden: bool,
    description: &str,
    parameters: Value,
    run: F,
) -> LiveTool
where
    F: Fn(Map<String, Value>, RunContext) -> Fut + 'static,
    Fut: std::future::Future<Output = Res<ToolDone>> + 'static,
{
    let run = Rc::new(run);
    LiveTool {
        name: name.into(),
        label: label.into(),
        description: description.into(),
        parameters,
        hidden,
        listed: None,
        saying: None,
        run: Rc::new(move |args, ctx| {
            let run = run.clone();
            Box::pin(async move { run(args, ctx).await })
        }),
    }
}
/// `typeof v === "string" ? v.trim().slice(0, max) : ""`
pub(crate) fn trimmed(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => js::cut(js::trim(s), max).to_string(),
        _ => String::new(),
    }
}
#[cfg(test)]
mod tests;
