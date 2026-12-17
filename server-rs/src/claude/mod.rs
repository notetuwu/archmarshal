// Claude Code as a place models come from: the CLI on this computer (`claude -p`), which answers with the person's
// Claude plan, so no API key is needed. One call is one answer, as with the other providers: the CLI is started with
// none of its own tools and no session, told what the assistant is and which tools the chat has, and given the
// conversation. Claude Code has no way to be handed tools for a single answer, so the tools are described in the
// system prompt and the model asks for one in a small block of text, which is read here and never shown.
// Also: the plan's limits as Claude Code's own /usage shows them.
mod ask;
mod control;
mod find;
mod prompt;
#[cfg(test)]
mod tests;
mod usage;

use serde::Serialize;

pub use ask::ask_claude;
pub use control::{claude_models, control};
pub use find::{find_claude, plan_env, with_plan_env};
pub use usage::{claude_plan_usage, forget_plan_usage, money, plan_notice, read_plan_usage};

/// The warning above the chat's message box.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    /// "warn" or "out"
    pub level: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resets_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub url: Option<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageLimit {
    pub name: String,
    /// Used, in percent.
    #[serde(serialize_with = "crate::shared::num::f")]
    pub percent: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resets_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub near: Option<bool>,
}
/// Paid usage beyond the plan, when it's turned on: money spent of the monthly cap.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct PlanExtra {
    #[serde(serialize_with = "crate::shared::num::f")]
    pub used: f64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub cap: f64,
    pub currency: String,
    pub reached: bool,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct PlanUsage {
    /// "pro", "max", "team"…, "" when not said.
    pub plan: String,
    pub limits: Vec<UsageLimit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra: Option<PlanExtra>,
}
