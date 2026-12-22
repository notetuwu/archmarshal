// What points the harness at a model server of the person's own (Strata, Basalt, Ollama), besides what every model
// that isn't Claude's plan gets (models.rs).
use super::models::{Env, How, answer_room};
use crate::ai::Found;
use crate::shared::types::{AiSettings, StrataEffort};

fn set(env: &mut Env, pairs: &[(&str, &str)]) {
    for (k, v) in pairs {
        env.insert(k.to_string(), v.to_string());
    }
}

/// A thinking level as the harness names it.
fn level(e: StrataEffort) -> &'static str {
    match e {
        StrataEffort::Xhigh => "max",
        StrataEffort::Off => "low",
        e => e.as_str(),
    }
}

/// `names`: the harness's names for its small and big models, all the one model; `key`: the server's, if it has one.
pub fn point(env: &mut Env, how: Option<How>, found: &Found, ai: &AiSettings, names: &[(&str, &str)], key: &str) {
    if how == Some(How::Strata) {
        set(env, names);
        // (It names a level in every request, "high" unless told otherwise, and that wins over the one Strata was
        // started with.)
        let effort = level(ai.code_effort);
        let ctx = ai.strata_ctx.to_string();
        let room = answer_room(ai.strata_ctx).to_string();
        let at = [
            ("ANTHROPIC_BASE_URL", ai.strata_url.as_str()),
            ("ANTHROPIC_AUTH_TOKEN", "strata-local"),
            ("CLAUDE_CODE_MAX_CONTEXT_TOKENS", ctx.as_str()),
            ("CLAUDE_CODE_MAX_OUTPUT_TOKENS", room.as_str()),
            ("CLAUDE_CODE_EFFORT_LEVEL", effort),
        ];
        set(env, &at);
    }
    // (Basalt speaks the Anthropic API itself.)
    if how == Some(How::Basalt) {
        set(env, names);
        let ctx = ai.basalt_ctx.to_string();
        let room = answer_room(ai.basalt_ctx).to_string();
        let at = [
            ("ANTHROPIC_BASE_URL", ai.basalt_url.as_str()),
            ("ANTHROPIC_AUTH_TOKEN", "basalt-local"),
            ("CLAUDE_CODE_MAX_CONTEXT_TOKENS", ctx.as_str()),
            ("CLAUDE_CODE_MAX_OUTPUT_TOKENS", room.as_str()),
            ("CLAUDE_CODE_EFFORT_LEVEL", level(ai.basalt_code_effort)),
        ];
        set(env, &at);
    }
    // (Any Ollama: this computer's, or one on another computer of the person's, which speaks the same Anthropic API.)
    if how == Some(How::Ollama) {
        set(env, names);
        let token = if key.is_empty() { "ollama".to_string() } else { key.to_string() };
        let ctx = ai.num_ctx.to_string();
        let room = answer_room(ai.num_ctx).to_string();
        let at = [
            ("ANTHROPIC_BASE_URL", found.provider.base_url.as_str()),
            ("ANTHROPIC_AUTH_TOKEN", token.as_str()),
            ("CLAUDE_CODE_MAX_CONTEXT_TOKENS", ctx.as_str()),
            ("CLAUDE_CODE_MAX_OUTPUT_TOKENS", room.as_str()),
        ];
        set(env, &at);
    }
}
