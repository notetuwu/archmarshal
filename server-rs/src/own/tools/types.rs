// What a tool of Archmarshal's own is, what it's called with and what it answers (see mod.rs).
use crate::base::*;
use crate::own::{ChatAllow, Kind, OwnContext};
use crate::shared::types::{Made, Picture};
use std::future::Future;

/// What a tool is called with.
pub type Args = Map<String, Value>;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Risk {
    Reads,
    ChangesArchmarshal,
    ChangesTheComputer,
}
impl Risk {
    pub fn as_str(self) -> &'static str {
        match self {
            Risk::Reads => "reads",
            Risk::ChangesArchmarshal => "changes Archmarshal",
            Risk::ChangesTheComputer => "changes the computer",
        }
    }
}

#[derive(Clone, Debug, Default)]
pub struct OwnResult {
    pub text: String,
    pub made: Option<Made>,
    /// Pictures for the model to look at (screen.rs): the chat sends them after the answer.
    pub pictures: Option<Vec<Picture>>,
}
impl OwnResult {
    pub fn text(text: impl Into<String>) -> OwnResult {
        OwnResult { text: text.into(), ..OwnResult::default() }
    }
    pub fn made(text: impl Into<String>, made: Made) -> OwnResult {
        OwnResult { text: text.into(), made: Some(made), pictures: None }
    }
}

/// Does what the person was asked about (checking again first).
pub type Go = Box<dyn FnOnce() -> Soon<Res<OwnResult>>>;
/// What a tool that changes something would do: `ask`, the question as the person reads it ("Make the folder C:\…
/// and a project "invoices" on it?"), and `go`, which does it.
pub struct Proposal {
    pub ask: String,
    pub go: Go,
    /// The least mode that does it unasked (Edits: Auto, All: Bypass). None: asked in every mode.
    pub free: Option<ChatAllow>,
}
impl Proposal {
    pub fn new<F: Future<Output = Res<OwnResult>> + 'static>(ask: impl Into<String>, go: F) -> Proposal {
        Proposal { ask: ask.into(), go: Box::new(move || Box::pin(go)), free: None }
    }
}

/// A tool's answer: done (or nothing to do), or what it would do once the person says yes.
pub enum Answer {
    Done(OwnResult),
    Ask(Proposal),
}
impl From<OwnResult> for Answer {
    fn from(r: OwnResult) -> Answer {
        Answer::Done(r)
    }
}
impl From<Proposal> for Answer {
    fn from(p: Proposal) -> Answer {
        Answer::Ask(p)
    }
}
/// Answer::Done with that text.
pub fn done(text: impl Into<String>) -> Res<Answer> {
    Ok(Answer::Done(OwnResult::text(text)))
}

pub type Run = Rc<dyn Fn(Args, OwnContext) -> Soon<Res<Answer>>>;
/// An async fn as a tool's `run`.
pub fn run<F, Fut>(f: F) -> Run
where
    F: Fn(Args, OwnContext) -> Fut + 'static,
    Fut: Future<Output = Res<Answer>> + 'static,
{
    Rc::new(move |a, c| Box::pin(f(a, c)))
}

pub struct OwnTool {
    /// As the model sees it (lowercase, "_"; in code mode after mcp__archmarshal__).
    pub name: &'static str,
    /// What a step of it says: before it's allowed, while it runs, once done.
    pub label: [&'static str; 3],
    /// What it's about, after the label in a step ("invoices"), from what it was called with.
    pub about: Option<fn(&Args) -> String>,
    /// What conversation mode says aloud when the conductor calls it without a word first; None: the label while it
    /// runs.
    pub saying: Option<fn(&Args) -> String>,
    pub description: String,
    /// Its arguments, as a JSON Schema object.
    pub parameters: Value,
    pub kinds: &'static [Kind],
    pub risk: Risk,
    /// A tool that reads answers; one that changes something answers a Proposal (or an answer, when there's nothing
    /// to do). Fails with `refused(…)` saying what the model should know when it can't.
    pub run: Run,
}

/// A tool's answer that says it couldn't, and why (the model reads it and goes on).
pub fn refused(why: impl Into<String>) -> Fail {
    Fail::kind("OwnRefused", why)
}
/// `throw new OwnRefused(…)` with a formatted message.
#[macro_export]
macro_rules! refuse {
    ($($t:tt)*) => { return Err($crate::own::tools::refused(format!($($t)*))) };
}

pub const ALL: &[Kind] = &[Kind::Chat, Kind::Code, Kind::Talk];
pub const NOT_CODE: &[Kind] = &[Kind::Chat, Kind::Talk];
pub const NOT_TALK: &[Kind] = &[Kind::Chat, Kind::Code];
pub const TALK: &[Kind] = &[Kind::Talk];

impl Kind {
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Chat => "chat",
            Kind::Code => "code",
            Kind::Talk => "talk",
        }
    }
}
impl ChatAllow {
    pub fn as_str(self) -> &'static str {
        match self {
            ChatAllow::Ask => "ask",
            ChatAllow::Edits => "edits",
            ChatAllow::All => "all",
        }
    }
}
/// A JSON Schema string with its description (`str(…)`).
pub fn str(description: &str) -> Value {
    json!({ "type": "string", "description": description })
}
