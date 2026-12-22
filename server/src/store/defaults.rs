// The settings a fresh copy starts with, the contexts Strata offers, and the small cleaners for strings and addresses.
use crate::base::js;
use crate::shared::theme::default_theme;
use crate::shared::types::*;
use serde_json::Value;

/// The contexts a Strata model can be started with (Settings → Local models → Strata). These are the ones offered
/// as buttons; any size between the two limits below can be typed. Qwen4-35B-A3B is made for 1,048,576 by its model
/// card; Strata 0.2.29 takes 256k as what it was trained on and adds rope scaling past that (which of the two is
/// right isn't settled), and people report it getting vaguer past 256k.
pub const STRATA_CTX: &[i64] = &[32768, 65536, 131072, 262144, 524288, 1048576];
pub const STRATA_CTX_MIN: i64 = 4096;
pub const STRATA_CTX_MAX: i64 = 8388608;
/// The trip planner's usual address.
pub const TRIP_URL: &str = "http://127.0.0.1:5173";

pub fn defaults() -> Settings {
    Settings {
        ai: AiSettings {
            ollama_url: "http://127.0.0.1:11434".into(),
            strata_url: "http://127.0.0.1:8080".into(),
            strata_model: String::new(),
            strata_ctx: 131072,
            strata_effort: StrataEffort::High,
            code_effort: StrataEffort::High,
            strata_idle: 0,
            strata_rate: 0.0,
            basalt_url: "http://127.0.0.1:8000".into(),
            basalt_dir: String::new(),
            basalt_packs: String::new(),
            basalt_last: String::new(),
            basalt_ctx: 131072,
            basalt_ram: 24,
            basalt_vision: true,
            basalt_effort: StrataEffort::High,
            basalt_code_effort: StrataEffort::High,
            basalt_think_limit: 0,
            basalt_idle: 0,
            auto_start: AutoStart { ollama: true, strata: false, basalt: false },
            find_local: true,
            servers: Vec::new(),
            keys: Default::default(),
            default_model: String::new(),
            num_ctx: 16384,
            claude_window: 0,
            local_helpers: 1,
            instructions: String::new(),
            gemini_project: String::new(),
        },
        // The trip planner at its usual address, with what it had before apps were a list. Others are added in Settings.
        apps: default_apps(),
        games: GameSettings::default(),
        mail: MailSettings::default(),
        theme: default_theme(),
        // (A new chat, as it always opened.)
        start: StartSettings { show: StartShow::New, project: String::new(), app: String::new() },
        side: SideSettings::default(),
    }
}
pub fn default_apps() -> Vec<AppEntry> {
    let all = Grants { models: true, gmail: true, drive: true, cloud: true };
    vec![AppEntry { url: TRIP_URL.into(), enabled: true, grants: all, start: None }]
}

/// A string, trimmed and cut to `max` ("" for what isn't one).
pub fn str(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => js::cut(js::trim(s), max).to_string(),
        _ => String::new(),
    }
}
/// An http(s) address without the slashes at its end, or the fallback.
pub fn url(v: Option<&Value>, fallback: &str) -> String {
    let s = str(v, 300);
    let s = s.trim_end_matches('/');
    if re!(r"^https?://[^\s]+$").is_match(s) { s.to_string() } else { fallback.to_string() }
}
/// Math.round
pub fn round(n: f64) -> f64 {
    (n + 0.5).floor()
}
