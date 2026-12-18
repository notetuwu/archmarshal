// How much of each connected AI is left (Settings → AI models → Usage and limits): the Claude plan's limits as
// Claude Code reports them, a Gemini key's exact limits per model (read from its Google Cloud project, with the
// Google account connected for that), and an OpenRouter key's credit. Models on this computer have no limits.
// Parts: gemini.rs, openrouter.rs; Claude's come from claude/.
mod gemini;
mod openrouter;
mod quotas;
#[cfg(test)]
mod tests;

use crate::base::*;
use crate::claude::{Notice, PlanUsage, claude_plan_usage, find_claude, money, plan_notice};
use crate::shared::types::{CloudId, ProviderKind};
use gemini::{GeminiView, gemini_now, gemini_project};
use openrouter::Credit;
pub use openrouter::openrouter;
use serde::Serialize;

#[derive(Serialize)]
struct ClaudeLimits {
    usage: Option<PlanUsage>,
}
#[derive(Serialize)]
struct GeminiWith {
    #[serde(flatten)]
    view: GeminiView,
    project: String,
}
#[derive(Serialize)]
struct Limits {
    /// Claude Code: None when it isn't on this computer; `usage` None when its limits can't be read (not signed in,
    /// or signed in with an API key, which has no plan).
    claude: Option<ClaudeLimits>,
    /// With a Gemini key saved.
    gemini: Option<GeminiWith>,
    /// With an OpenRouter key saved.
    openrouter: Option<Credit>,
    /// The services whose limits can't be read with a key (their own pages say).
    unknown: Vec<CloudId>,
}

/// GET /api/limits (fresh reads Gemini's again rather than what was read in the last ten minutes).
pub async fn limits(fresh: bool) -> Value {
    let settings = crate::store::read_settings();
    let keys = &settings.ai.keys;
    let has = |id| keys.get(&id).is_some_and(|k| !k.is_empty());
    let claude = async {
        match find_claude() {
            Some(_) => Some(ClaudeLimits { usage: claude_plan_usage().await }),
            None => None,
        }
    };
    let gemini = async {
        match has(CloudId::Gemini) {
            true => Some(gemini_now(fresh).await),
            false => None,
        }
    };
    let router = async {
        match keys.get(&CloudId::Openrouter).filter(|k| !k.is_empty()) {
            Some(k) => Some(openrouter(k).await),
            None => None,
        }
    };
    let (claude, g, openrouter) = futures_util::join!(claude, gemini, router);
    let l = Limits {
        claude,
        gemini: g.map(|view| GeminiWith { view, project: gemini_project() }),
        openrouter,
        unknown: [CloudId::Anthropic, CloudId::Openai].into_iter().filter(|id| has(*id)).collect(),
    };
    serde_json::to_value(&l).unwrap_or(Value::Null)
}

/// A warning for the chat's message box while the picked model's usage is critical: a limit or credit nearly (from
/// 80%) or fully used. None: nothing to say, or nothing known. (As in the trip planner's chats.)
pub async fn usage_notice(model_id: &str) -> Option<Notice> {
    let crate::ai::Found { provider, model } = crate::ai::find_model(model_id)?;
    if provider.kind == ProviderKind::Claude {
        return plan_notice(&claude_plan_usage().await?, &model);
    }
    if provider.cloud == Some(CloudId::Gemini) {
        let view = gemini_now(false).await;
        let m = view.limits?.models.into_iter().find(|x| x.model == model)?;
        let per_day = m.per_day.flatten().filter(|n| *n > 0.0)?;
        let share = m.used as f64 / per_day;
        if share < 0.8 {
            return None;
        }
        let text = if share >= 1.0 {
            format!("{model} has used its {} requests for today", js::grouped(per_day))
        } else {
            format!("{} of {model}'s {} requests for today are used", js::grouped(m.used as f64), js::grouped(per_day))
        };
        let level = if share >= 1.0 { "out" } else { "warn" };
        let (resets_at, url) =
            (Some(crate::usage::quota_day(None).reset_at), Some("https://aistudio.google.com/usage".into()));
        return Some(Notice { level: level.into(), text, resets_at, url });
    }
    if provider.cloud == Some(CloudId::Openrouter)
        && let Some(key) = provider.api_key.as_deref().filter(|k| !k.is_empty())
    {
        let Credit::Known { used, cap: Some(cap), .. } = openrouter(key).await else { return None };
        if cap == 0.0 || used / cap < 0.8 {
            return None;
        }
        let out = used >= cap;
        let text = if out {
            "Your OpenRouter key's credit is used up".to_string()
        } else {
            format!("Your OpenRouter key has {} of its credit left", money(cap - used, "USD"))
        };
        let level = if out { "out" } else { "warn" };
        return Some(Notice {
            level: level.into(),
            text,
            resets_at: None,
            url: Some("https://openrouter.ai/settings/credits".into()),
        });
    }
    None
}
