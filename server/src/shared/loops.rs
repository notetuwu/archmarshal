// "Keep going" (a mode of a project's chat): from one ask the chat builds, runs what it built, looks at it, has it
// judged against a checklist of what "done" means, and goes round again until it's complete, unattended. What the
// server and the page say to each other about it (routes under /api/loop/, server/loops/).
use crate::shared::types::Picture;
use serde::{Deserialize, Serialize};

str_enum! {
    pub enum ItemState { Open = "open", Done = "done", Dropped = "dropped" }
}
str_enum! {
    pub enum ItemBy { Check = "check", Judge = "judge", Builder = "builder", Person = "person" }
}
/// One thing that has to be true for the work to be done.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct LoopItem {
    pub id: String,
    pub text: String,
    /// "open": not yet; "done": met, with `evidence`; "dropped": the person took it off the list.
    pub state: ItemState,
    /// Why it counts as met (or what's still wrong with it), in a sentence, with what shows it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub evidence: Option<String>,
    /// Who said so last (the builder alone never makes it "done").
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub by: Option<ItemBy>,
    /// Added by the person, not from the plan.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub own: Option<bool>,
}
/// An automatic check of a round: no opinion in it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct LoopCheck {
    pub name: String,
    pub ok: bool,
    /// What it found, cut to a few lines.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub detail: Option<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Changed {
    pub files: i64,
    pub added: i64,
    pub removed: i64,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Shot {
    pub name: String,
    pub of: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Verdict {
    pub by: String,
    pub done: bool,
    pub missing: Vec<String>,
    pub at: i64,
}
/// One round: the builder worked, its work was committed, checked, looked at, and (some rounds) judged.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct LoopRound {
    pub n: i64,
    pub started_at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ended_at: Option<i64>,
    /// The commit of the round's work in the chat's copy ("" when it changed nothing).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub commit: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub changed: Option<Changed>,
    /// What the builder said it did, in a sentence or two.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub checks: Option<Vec<LoopCheck>>,
    /// Screenshots taken of what was built: names under GET /api/loop/:chatId/shot/<name>, with what each shows.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub shots: Option<Vec<Shot>>,
    /// The judge's verdict, on the rounds it looked: what's still missing or broken, most important first.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub verdict: Option<Verdict>,
    /// Why the round ended other than normally ("the model didn't answer", "stopped", "cut off by a restart").
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
}

str_enum! {
    /// planning: writing the checklist; building: the builder's turn runs; checking: committing, automatic checks,
    /// screenshots; judging; waiting: a step wants the person's OK; holding: the model crawls or isn't there, it waits
    /// and tries again by itself; paused: by the person; done: the judge says everything is met; stopped: by the
    /// person, or a limit was reached (`why`); failed: it can't go on (`why`).
    pub enum LoopStatus {
        Planning = "planning", Building = "building", Checking = "checking", Judging = "judging",
        Waiting = "waiting", Holding = "holding", Paused = "paused", Done = "done", Stopped = "stopped",
        Failed = "failed",
    }
}
/// A chat's loop: kept in the chat (Chat.loop), so it survives a restart of the server.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[serde(default)]
pub struct LoopState {
    /// What was asked, as the person wrote it (and, when it was sharpened first, as it was sent).
    pub goal: String,
    pub status: LoopStatus,
    /// For "stopped", "failed", "holding", "waiting": why, in plain words.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub why: Option<String>,
    pub items: Vec<LoopItem>,
    pub rounds: Vec<LoopRound>,
    /// What it assumed where it would otherwise have asked, and the questions it keeps for the end.
    pub assumptions: Vec<String>,
    pub questions: Vec<String>,
    /// The limits: rounds, minutes of work in all, and how often the judge looks (every n-th round).
    pub max_rounds: i64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub max_minutes: f64,
    pub judge_every: i64,
    /// Who judges the rounds ("" = the builder's own model), and who gives the final verdict ("" = `judge`).
    pub judge: String,
    pub final_judge: String,
    /// Say only what's necessary (see Chat.quiet).
    pub quiet: bool,
    pub started_at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ended_at: Option<i64>,
    /// Minutes of actual work so far (not the waiting).
    #[serde(serialize_with = "crate::shared::num::f")]
    pub worked_minutes: f64,
    /// Pause was asked while a step runs: it becomes "paused" when that step is through.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub pausing: Option<bool>,
    /// What it is doing right now, in one plain sentence. Gone when it has ended.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub doing: Option<String>,
    /// With "stopped": it looks finished, so it's to be told as a good end, to be reviewed.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub likely_done: Option<bool>,
}

/// POST /api/loop/start: a new chat of the project, in a separate copy, started on the ask.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoopStart {
    pub project: String,
    pub text: String,
    pub model: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub images: Option<Vec<Picture>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub max_rounds: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default, serialize_with = "crate::shared::num::opt")]
    pub max_minutes: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub judge_every: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub judge: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub final_judge: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub quiet: Option<bool>,
}
pub struct LoopDefaults {
    pub max_rounds: i64,
    pub max_minutes: f64,
    pub judge_every: i64,
    pub quiet: bool,
}
pub const LOOP_DEFAULTS: LoopDefaults =
    LoopDefaults { max_rounds: 12, max_minutes: 240.0, judge_every: 2, quiet: true };
