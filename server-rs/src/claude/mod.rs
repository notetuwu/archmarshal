// Stub: the functions of server/claude other modules call (server-rs/PORTING.md).
#![allow(unused)]
use crate::base::*;
use crate::shared::{code::*, drive::*, loops::*, mail_desk::*, manner::*, office::*, program_update::*, projects::*};
use crate::shared::{protocol::*, runs::*, term::*, tests::*, types::*};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, Serialize)]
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
#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsageLimit {
    pub id: String,
    pub name: String,
    pub used: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resets_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct PlanExtra {
    pub used: f64,
    pub cap: f64,
    pub currency: String,
    pub reached: bool,
}
#[derive(Clone, Debug, Default, Serialize)]
pub struct PlanUsage {
    pub plan: String,
    pub limits: Vec<UsageLimit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub extra: Option<PlanExtra>,
}
pub async fn ask_claude(a: crate::ai::Ask) -> Res<crate::ai::Answer> {
    todo!()
}
/// Claude Code's models: id, name.
pub async fn claude_models() -> Vec<(String, String)> {
    todo!()
}
/// Where Claude Code is on this computer.
pub fn find_claude() -> Option<String> {
    todo!()
}
pub fn plan_notice(u: &PlanUsage, model: &str) -> Option<Notice> {
    todo!()
}
pub async fn claude_plan_usage() -> Option<PlanUsage> {
    todo!()
}
pub fn forget_plan_usage() {
    // TEMP
}
/// The environment Claude Code is started with when it uses the person's plan (find.ts's planEnv): the whole of it.
pub fn plan_env() -> Vec<(String, String)> {
    todo!()
}
