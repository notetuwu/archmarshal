// One thing the harness did in an answer (a part of it, shown as a step that opens).
use crate::shared::types::Made;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};

str_enum! {
    pub enum StepKind {
        Run = "run", Read = "read", Edit = "edit", Write = "write", Search = "search", Todo = "todo", Web = "web",
        Agent = "agent", Question = "question", Plan = "plan", Other = "other",
    }
}
str_enum! {
    /// "asking": waiting for the person to allow it (`ask` says what); "denied": they said no, or it wasn't allowed.
    pub enum StepStatus { Running = "running", Asking = "asking", Done = "done", Error = "error", Denied = "denied" }
}
/// Only in what the page is sent (shared/step_cut.rs): the full lengths of what was cut. Never on disk.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StepCut {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub output: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub command: Option<i64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct StepChange {
    pub old: String,
    pub new: String,
}
str_enum! {
    pub enum TodoStatus { Pending = "pending", InProgress = "in_progress", Completed = "completed" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Todo {
    pub text: String,
    pub status: TodoStatus,
}
tag!(CodeTag, "code");

/// One thing the harness did in an answer.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct CodeStep {
    #[serde(rename = "type", default)]
    pub tag: CodeTag,
    pub id: String,
    /// The harness's own name for the tool ("Bash", "Read", "Edit", "Write", "Glob", "Grep", "TodoWrite", "Task"…).
    pub tool: String,
    pub kind: StepKind,
    /// In plain words, past tense once done: "Ran npm test", "Edited src/app.ts", "Read package.json".
    pub label: String,
    pub status: StepStatus,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
    /// The file it's about: relative to the folder, forward slashes (absolute when it's outside the folder).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub file: Option<String>,
    /// A file in one of the project's other folders: that folder, in full; `file` then starts with its name.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub root: Option<String>,
    /// The first line it touched or read (1-based), when known.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub line: Option<i64>,
    /// A command that was run (kind "run"), or the pattern searched for.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub command: Option<String>,
    /// What came back (a command's output, a search's hits), cut to about 20,000 characters.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub output: Option<String>,
    /// Only in what the page is sent: `output` and `command` were cut, and these are their full lengths.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cut: Option<StepCut>,
    /// An edit or a new file: each replaced text and what replaced it ("" for a new file's `old`).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub changes: Option<Vec<StepChange>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub added: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub removed: Option<i64>,
    /// A to-do list the harness keeps (kind "todo"): as it stands after this step.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub todos: Option<Vec<Todo>>,
    /// A question the harness asks the person (kind "question"); `answers` once answered (by question text).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub questions: Option<Vec<CodeQuestion>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub answers: Option<IndexMap<String, String>>,
    /// "denied" by the app, not the person: a model on this computer was going round in circles (always true).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub circled: Option<bool>,
    /// Plan mode: the plan it wants to carry out (Markdown), shown for approval while the step is "asking".
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub plan: Option<String>,
    /// A step a helper took (the harness's Task tool): the helper's own step, by its id.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub parent: Option<String>,
    /// A helper (kind "agent"): what it's called, what it was told, which kind it is, how many tokens it used.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub agent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tokens: Option<i64>,
    /// How long it took, once done.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ms: Option<i64>,
    /// A picture the chat's browser took in this step: its name, served at GET /api/loop/<chatId>/shot/<name>.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub shot: Option<String>,
    /// One of Archmarshal's own tools: asked once, never "always" (always true).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub once: Option<bool>,
    /// While such a step asks: the question, in full.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ask: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub made: Option<Made>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct QuestionOption {
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub description: Option<String>,
}
/// One question with answers to pick from (`multi`: several may be picked).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct CodeQuestion {
    pub q: String,
    /// A word or two naming it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub header: Option<String>,
    pub options: Vec<QuestionOption>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub multi: Option<bool>,
}
