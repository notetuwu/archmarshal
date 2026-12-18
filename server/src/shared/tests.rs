// A project's tests as a step (server/code/tests/): the person's own command ("npm test"), run as them in the
// project's folder by hand, or in a chat's folder when a code turn of the project ends that changed files.
//
// The command is the person's alone. It is set only by PATCH /api/projects/:id {tests} from a page of this computer
// (a browser's own request: a local Origin and Sec-Fetch-Site "same-origin"); anything else gets 403, so neither the
// chats' tools nor an app's server can set it. A chat's own tools may read it and its runs, and run it only after the
// person said yes to the command, shown to them; none sets it.
//
// GET  /api/projects/:id/tests?chat=…   → TestsState: that chat's runs (without their output), the one running now in
//                                         the project, the latest of all.
// POST /api/projects/:id/tests          → TestRun: a run by hand, in the project's folder (one still running is replaced).
// POST /api/projects/:id/tests/stop     → {ok}
// GET  /api/projects/:id/tests/:runId   → TestRun with its output.
use crate::base::js;
use serde::{Deserialize, Serialize};

/// The project's tests (Project.tests). Unset, or an empty command: off, and nothing of them is shown.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTests {
    pub command: String,
    /// Run them when a code turn of the project ends that changed files.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub after_turn: Option<bool>,
    /// A failure after a turn goes back to the chat by itself, up to this many times per message the person sent.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub send_back: Option<i64>,
    /// A run is stopped after this many minutes (TEST_MINUTES when unset).
    #[serde(skip_serializing_if = "Option::is_none", default, serialize_with = "crate::shared::num::opt")]
    pub minutes: Option<f64>,
}
pub const SEND_BACK_MOST: i64 = 3;
pub const TEST_MINUTES: i64 = 5;

str_enum! {
    pub enum TestBy { Hand = "hand", Turn = "turn" }
}
str_enum! {
    /// "replaced": a newer run took its place before it was through.
    pub enum TestState {
        Running = "running", Passed = "passed", Failed = "failed", Timeout = "timeout", Stopped = "stopped",
        Replaced = "replaced", Error = "error",
    }
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct NOf {
    pub n: i64,
    pub of: i64,
}
/// One run of a project's tests. `output` only when one run is asked for: its end, when it was long (`cut`).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestRun {
    pub id: String,
    pub project: String,
    pub command: String,
    pub folder: String,
    pub by: TestBy,
    /// The chat whose turn it followed, and that answer's `at` (ChatMessage.at).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub chat_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub answer_at: Option<i64>,
    pub state: TestState,
    pub started_at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ms: Option<i64>,
    /// None: not set; Some(None): null (it ended without a code).
    #[serde(skip_serializing_if = "Option::is_none", default, with = "crate::shared::macros::nullable")]
    pub code: Option<Option<i64>>,
    /// Why it couldn't run ("error"), or why its failure wasn't sent back.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub output: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cut: Option<bool>,
    /// Its failure went back to the chat by itself: the how-manieth time, of how many. `limit`: it didn't, the
    /// times were used up (this many).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub auto: Option<NOf>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub limit: Option<i64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct TestsState {
    pub running: Option<TestRun>,
    pub last: Option<TestRun>,
    pub runs: Vec<TestRun>,
}

/// How a failure is put to the chat. `auto`: sent by itself (the server counts those by this beginning).
pub const AUTO_SENT: &str = "The project's tests failed after your changes (sent by itself";
pub fn failure_text(run: &TestRun, auto: Option<NOf>) -> String {
    let out = run.output.as_deref().unwrap_or("");
    let out = re!(r"\r\n?").replace_all(out, "\n");
    let out = re!(r"\x1b\[[0-9;?]*[A-Za-z]").replace_all(&out, "");
    let lines: Vec<&str> = out.trim_end().split('\n').collect();
    let joined = lines[lines.len().saturating_sub(120)..].join("\n");
    let end = if js::len(&joined) > 6000 { js::from(&joined, -6000) } else { &joined };
    let why = if run.state == TestState::Timeout {
        "they were stopped: they took too long".to_string()
    } else {
        format!("exit code {}", run.code.flatten().map_or("unknown".into(), |c| c.to_string()))
    };
    let head = match auto {
        Some(a) => format!("{AUTO_SENT}, {} of {}: `{}`, {why}).", a.n, a.of, run.command),
        None => format!("The project's tests failed (`{}`, {why}).", run.command),
    };
    let body = end.replace("```", "'''");
    let body = if body.is_empty() { "(nothing)".to_string() } else { body };
    format!(
        "{head} The end of what they printed:\n\n```\n{body}\n```\n\nFind out why and fix it. If a test itself is wrong, or can't pass here, say so rather than changing it just to make it pass."
    )
}
