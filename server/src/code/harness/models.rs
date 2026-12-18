// Which models can drive the harness, how it's pointed at one (its environment and arguments), whether a local
// model server answers first, and its errors in plain words.
use super::common::short;
use crate::ai::Found;
use crate::base::*;
use crate::shared::network::ModelPlace;
use crate::shared::types::{CloudId, Provider, ProviderKind, StrataEffort};
use indexmap::IndexMap;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum How {
    Plan,
    Strata,
    Ollama,
    Anthropic,
    Openrouter,
}
pub fn how_of(p: &Provider) -> Option<How> {
    let key = p.api_key.as_deref().is_some_and(|k| !k.is_empty());
    if p.kind == ProviderKind::Claude {
        Some(How::Plan)
    } else if p.id == "strata" {
        Some(How::Strata)
    } else if p.kind == ProviderKind::Ollama {
        Some(How::Ollama)
    } else if p.cloud == Some(CloudId::Anthropic) && key {
        Some(How::Anthropic)
    } else if p.cloud == Some(CloudId::Openrouter) && key {
        Some(How::Openrouter)
    } else {
        None
    }
}

/// Whether this model can drive the harness (and so whether Code is offered with it).
pub fn can_code(provider: &Provider) -> bool {
    how_of(provider).is_some() && crate::claude::find_claude().is_some()
}

/// How many tokens one answer of a local model may have, its thinking included, by the context it has. A file is
/// written in one answer: cut off in the middle it isn't written at all, and the model is only told its JSON is
/// broken. (At 8192 for every context, 20 of 23 such failures seen until 2026-12-17 were answers cut off there.)
pub fn answer_room(context: i64) -> i64 {
    (context / 4).max(8192).min(32_000)
}
/// The same for a model that drives the harness; None: one that isn't local, which has its own limit.
pub fn answer_room_of(provider: &Provider) -> Option<i64> {
    let how = how_of(provider);
    let ai = &crate::store::read_settings().ai;
    match how {
        Some(How::Strata) => Some(answer_room(ai.strata_ctx)),
        Some(How::Ollama) => Some(answer_room(ai.num_ctx)),
        _ => None,
    }
}

/// The harness's whole environment, by name.
pub type Env = IndexMap<String, String>;

/// The environment and the arguments that point the harness at this model.
pub fn point_at(found: &Found) -> (Env, Vec<String>) {
    let env = std::env::vars_os().filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?))).collect();
    point_from(env, found)
}
/// The same from `env`, this server's own environment.
pub fn point_from(mut env: Env, found: &Found) -> (Env, Vec<String>) {
    let how = how_of(&found.provider);
    let ai = crate::store::read_settings().ai.clone();
    let set = |env: &mut Env, pairs: &[(&str, &str)]| {
        for (k, v) in pairs {
            env.insert(k.to_string(), v.to_string());
        }
    };
    // (Dev servers the model starts must not open a window on the person's screen: Vite, webpack and the like read
    // BROWSER, and "none" means open nothing — the page is looked at with the browser tools instead.)
    set(&mut env, &[("BROWSER", "none")]);
    if how == Some(How::Plan) {
        // The plan's login, never a key or another server from the environment.
        for k in ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_MODEL"] {
            env.shift_remove(k);
        }
        let args = if !found.model.is_empty() && found.model != "default" {
            vec!["--model".into(), found.model.clone()]
        } else {
            vec![]
        };
        return (env, args);
    }
    // Nothing inherited that says where to ask or how (a key, a cloud to use, limits); where Git Bash is stays.
    env.retain(|k, _| {
        !re!(r"(?i)^(ANTHROPIC_|CLAUDE_CODE_|CLAUDECODE$|CLAUDE_CONFIG_DIR$)").is_match(k)
            || re!(r"(?i)GIT_BASH").is_match(k)
    });
    let config = crate::store::data().join("code").join("claude-config");
    let _ = std::fs::create_dir_all(&config);
    let config = files::text(&config);
    set(
        &mut env,
        &[
            ("CLAUDE_CONFIG_DIR", &config),
            ("CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC", "1"),
            ("DISABLE_AUTOUPDATER", "1"),
            ("DISABLE_TELEMETRY", "1"),
        ],
    );
    // (The harness asks for "its" small and big models by these names: all are the one model.)
    let m = found.model.as_str();
    let names = [
        ("ANTHROPIC_MODEL", m),
        ("ANTHROPIC_SMALL_FAST_MODEL", m),
        ("ANTHROPIC_DEFAULT_SONNET_MODEL", m),
        ("ANTHROPIC_DEFAULT_OPUS_MODEL", m),
        ("ANTHROPIC_DEFAULT_HAIKU_MODEL", m),
    ];
    let key = found.provider.api_key.clone().unwrap_or_default();
    match how {
        Some(How::Anthropic) => {
            set(&mut env, &[("ANTHROPIC_API_KEY", &key)]);
            return (env, vec!["--model".into(), found.model.clone()]);
        }
        Some(How::Openrouter) => {
            set(&mut env, &names);
            let at = [
                ("ANTHROPIC_BASE_URL", "https://openrouter.ai/api"),
                ("ANTHROPIC_AUTH_TOKEN", key.as_str()),
                ("ANTHROPIC_API_KEY", ""),
            ];
            set(&mut env, &at);
        }
        _ => {}
    }
    // (A model on this computer goes without the harness's own memory of the folder: its instructions are about 600
    // tokens of every request, read again and again by a model that is slow to read, and it rarely wrote one.
    // Measured on 2026-12-12, code/circles. The tools it never used were left in: taking them out saved only 200 more.)
    if matches!(how, Some(How::Strata | How::Ollama)) {
        // (Its to-do list is TodoWrite, one small tool: the harness (2.1.352) has four task tools in its place, and
        // gave neither when asked for TodoWrite. And no stand-in for tools it would look up later: there are none.)
        set(&mut env, &[("CLAUDE_CODE_DISABLE_AUTO_MEMORY", "1"), ("CLAUDE_CODE_ENABLE_TASKS", "0")]);
        set(&mut env, &[("ENABLE_TOOL_SEARCH", "false")]);
    }
    if how == Some(How::Strata) {
        set(&mut env, &names);
        // (It names a level in every request, "high" unless told otherwise, and that wins over the one Strata was
        // started with.)
        let effort = match ai.code_effort {
            StrataEffort::Xhigh => "max",
            StrataEffort::Off => "low",
            e => e.as_str(),
        };
        let ctx = ai.strata_ctx.to_string();
        let room = answer_room(ai.strata_ctx).to_string();
        let at = [
            ("ANTHROPIC_BASE_URL", ai.strata_url.as_str()),
            ("ANTHROPIC_AUTH_TOKEN", "strata-local"),
            ("CLAUDE_CODE_MAX_CONTEXT_TOKENS", ctx.as_str()),
            ("CLAUDE_CODE_MAX_OUTPUT_TOKENS", room.as_str()),
            ("CLAUDE_CODE_EFFORT_LEVEL", effort),
        ];
        set(&mut env, &at);
    }
    // (Any Ollama: this computer's, or one on another computer of the person's, which speaks the same Anthropic API.)
    if how == Some(How::Ollama) {
        set(&mut env, &names);
        let token = if key.is_empty() { "ollama".to_string() } else { key.clone() };
        let ctx = ai.num_ctx.to_string();
        let room = answer_room(ai.num_ctx).to_string();
        let at = [
            ("ANTHROPIC_BASE_URL", found.provider.base_url.as_str()),
            ("ANTHROPIC_AUTH_TOKEN", token.as_str()),
            ("CLAUDE_CODE_MAX_CONTEXT_TOKENS", ctx.as_str()),
            ("CLAUDE_CODE_MAX_OUTPUT_TOKENS", room.as_str()),
        ];
        set(&mut env, &at);
    }
    (env, vec![])
}

/// An error of the harness in plain words.
pub fn plain_error(msg: &str, found: &Found) -> String {
    let how = how_of(&found.provider);
    let where_ = if how == Some(How::Plan) { "Claude" } else { found.provider.name.as_str() };
    if re!(r"(?i)ECONNREFUSED|Connection error|fetch failed|ENOTFOUND|ETIMEDOUT").is_match(msg) {
        let hint = if found.provider.local {
            " (is it still running?)"
        } else if found.provider.place == ModelPlace::Network {
            " (is that computer on?)"
        } else {
            " (is the internet there?)"
        };
        return format!("{where_} isn't answering{hint}: {}", short(msg, 200));
    }
    if re!(r"(?i)\b401\b|authentication|invalid.*api.?key|/login").is_match(msg) {
        return if how == Some(How::Plan) {
            "Claude Code isn't signed in. Run “claude” in a terminal once and sign in.".into()
        } else {
            format!("{where_} refused the key: {}", short(msg, 200))
        };
    }
    js::cut(msg, 600).to_string()
}
