// Settings as read from settings.json, made safe: every value checked, anything unknown or out of range replaced by
// its default, and what older versions kept carried over.
use super::defaults::{STRATA_CTX_MAX, STRATA_CTX_MIN, default_apps, defaults, round, str, url};
use crate::base::js;
use crate::shared::network::{ServerKind, base_for, loose_address};
use crate::shared::theme::clean_theme;
use crate::shared::types::*;
use indexmap::IndexMap;
use serde_json::Value;
use std::collections::HashSet;

fn clean_server(p: &Value) -> Option<Server> {
    // (One added in Settings → Local models → Other computers says what it speaks, and its address may be typed
    // loosely: "raspberrypi.local", "192.168.1.50:11434". One added before that keeps its address as it was.)
    let kind = p.get("kind").and_then(Value::as_str).and_then(ServerKind::parse);
    let base_url = match kind {
        Some(k) => loose_address(&str(p.get("baseUrl"), 300)).map(|a| base_for(k, &a)).unwrap_or_default(),
        None => url(p.get("baseUrl"), ""),
    };
    if base_url.is_empty() {
        return None;
    }
    let id = p.get("id").filter(|v| js::truthy(v)).map(js::text).unwrap_or_default();
    let host = || {
        url::Url::parse(&base_url).ok().map_or(String::new(), |u| match (u.host_str(), u.port()) {
            (Some(h), Some(p)) => format!("{h}:{p}"),
            (Some(h), None) => h.to_string(),
            _ => String::new(),
        })
    };
    let name = Some(str(p.get("name"), 40)).filter(|n| !n.is_empty()).unwrap_or_else(host);
    let key = str(p.get("apiKey"), 400);
    Some(Server {
        id: if re!(r"^[\w-]{1,40}$").is_match(&id) { id } else { format!("s{}", js::cut(&js::uuid(), 8)) },
        name,
        base_url,
        api_key: (!key.is_empty()).then_some(key),
        kind,
        own: p.get("own").and_then(Value::as_bool),
    })
}

/// The added apps, one per address. (Before apps were a list there was only the trip planner: it carries over.)
fn clean_apps(a: Option<&Value>) -> Vec<AppEntry> {
    let Some(a) = a else { return default_apps() };
    if let Some(trip) = a.get("trip").filter(|t| js::truthy(t) && !a.is_array()) {
        let all = Grants { models: true, gmail: true, drive: true, cloud: true };
        let enabled = trip.get("enabled") != Some(&Value::Bool(false));
        return vec![AppEntry {
            url: url(trip.get("url"), super::defaults::TRIP_URL),
            enabled,
            grants: all,
            start: None,
        }];
    }
    let Some(list) = a.as_array() else { return default_apps() };
    let mut seen = HashSet::new();
    let is_true = |v: Option<&Value>| v == Some(&Value::Bool(true));
    let mut out = Vec::new();
    for x in list {
        let at = url(x.get("url"), "");
        // (How to start it: only kept with a command, for an app on this computer.)
        let s = x.get("start");
        let command = str(s.and_then(|s| s.get("command")), 1000);
        let start = (!command.is_empty() && re!(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$").is_match(&at))
            .then(|| AppStart {
                cwd: str(s.and_then(|s| s.get("cwd")), 500),
                command,
                auto: is_true(s.and_then(|s| s.get("auto"))),
            });
        if at.is_empty() || !seen.insert(at.clone()) {
            continue;
        }
        let g = x.get("grants");
        let grant = |k: &str| is_true(g.and_then(|g| g.get(k)));
        out.push(AppEntry {
            url: at,
            enabled: x.get("enabled") != Some(&Value::Bool(false)),
            grants: Grants {
                models: grant("models"),
                gmail: grant("gmail"),
                drive: grant("drive"),
                cloud: grant("cloud"),
            },
            start,
        });
    }
    out.truncate(30);
    out
}

/// Programs by full path or name ("blender.exe"; "steam:123" for one of Steam's), each once.
fn clean_programs(v: Option<&Value>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for x in v.and_then(Value::as_array).into_iter().flatten() {
        let s = str(Some(x), 500);
        let s = s.strip_prefix('"').unwrap_or(&s);
        let s = s.strip_suffix('"').unwrap_or(s);
        if !s.is_empty() && !re!(r"[|\x00-\x1f]").is_match(s) && seen.insert(s.to_lowercase()) {
            out.push(s.to_string());
        }
    }
    out.truncate(100);
    out
}

/// A number from what may be one (Number(v); NaN for what isn't).
fn number(v: Option<&Value>) -> f64 {
    v.map_or(f64::NAN, js::number)
}

pub fn clean(s: &Value) -> Settings {
    let d = defaults();
    let ai = s.get("ai").filter(|a| js::truthy(a)).cloned().unwrap_or(Value::Null);
    let g = |k: &str| ai.get(k);
    // (The first version kept a list of "providers": its Ollama address and other servers carry over.)
    let old: &[Value] = g("providers").and_then(Value::as_array).map_or(&[], |a| a.as_slice());
    let old_of = |kind: &'static str| old.iter().filter(move |p| p.get("kind").and_then(Value::as_str) == Some(kind));
    let mut keys = std::collections::BTreeMap::new();
    for id in CLOUD_IDS {
        let k = str(g("keys").and_then(|k| k.get(id.as_str())), 400);
        if !k.is_empty() {
            keys.insert(*id, k);
        }
    }
    let ollama = match g("ollamaUrl").filter(|v| !v.is_null()) {
        Some(v) => Some(v),
        None => old_of("ollama").next().and_then(|p| p.get("baseUrl")),
    };
    let effort = |k: &str| g(k).and_then(Value::as_str).and_then(StrataEffort::parse);
    let ctx = number(g("strataCtx"));
    let num_ctx = number(g("numCtx"));
    let helpers = number(g("localHelpers"));
    let model = str(g("strataModel"), 300);
    let project = str(g("geminiProject"), 60);
    let servers: Vec<Server> = match g("servers").and_then(Value::as_array) {
        Some(list) => list.iter().filter_map(clean_server).collect(),
        None => old_of("openai").filter_map(clean_server).collect(),
    };
    let auto = g("autoStart");
    let mail = s.get("mail");
    let mut signatures = IndexMap::new();
    if let Some(m) = mail.and_then(|m| m.get("signatures")).and_then(Value::as_object) {
        let ok = m.iter().filter(|(k, v)| {
            re!(r"^[^\s@]+@[^\s@]+$").is_match(k) && v.as_str().is_some_and(|v| !js::trim(v).is_empty())
        });
        for (k, v) in ok.take(20) {
            signatures.insert(k.clone(), js::cut(v.as_str().unwrap_or(""), 2000).to_string());
        }
    }
    let games = s.get("games");
    let is_true = |v: Option<&Value>| v == Some(&Value::Bool(true));
    let st = s.get("start");
    let start_project = str(st.and_then(|x| x.get("project")), 300);
    Settings {
        ai: AiSettings {
            ollama_url: url(ollama, &d.ai.ollama_url),
            strata_url: url(g("strataUrl"), &d.ai.strata_url),
            strata_model: if re!(r"^[\w.\-]{0,60}/[\w.\-]{1,60}$").is_match(&model) { model } else { String::new() },
            strata_ctx: if ctx >= STRATA_CTX_MIN as f64 && ctx <= STRATA_CTX_MAX as f64 {
                round(ctx) as i64
            } else {
                d.ai.strata_ctx
            },
            strata_effort: effort("strataEffort").unwrap_or(d.ai.strata_effort),
            // (Code chats were always asked with "high", whatever the setting said: Claude Code says so in every request.)
            code_effort: match effort("codeEffort") {
                Some(StrataEffort::Off) => StrataEffort::Low,
                Some(e) => e,
                None => d.ai.code_effort,
            },
            // (Whole minutes, a day at most. Settings offers a few; any number is kept, which is how it's tried out with 1.)
            strata_idle: or0(round(number(g("strataIdle")))).clamp(0.0, 1440.0) as i64,
            // (MB a second to a tenth, 0.1 to 10,000; 0 or anything else: no limit.)
            strata_rate: or0(round(number(g("strataRate")) * 10.0) / 10.0).min(10000.0).max(0.0),
            // (Ollama was always started when it wasn't running, so that stays on until it's switched off.)
            auto_start: AutoStart {
                ollama: auto.and_then(|a| a.get("ollama")) != Some(&Value::Bool(false)),
                strata: is_true(auto.and_then(|a| a.get("strata"))),
            },
            find_local: g("findLocal") != Some(&Value::Bool(false)),
            servers,
            keys,
            default_model: str(g("defaultModel"), 300),
            num_ctx: if num_ctx.is_finite() && (2048.0..=262144.0).contains(&num_ctx) {
                round(num_ctx) as i64
            } else {
                d.ai.num_ctx
            },
            local_helpers: if (1.0..=8.0).contains(&helpers) { round(helpers) as i64 } else { d.ai.local_helpers },
            instructions: str(g("instructions"), 4000),
            gemini_project: if re!(r"^[\w:.-]{4,60}$").is_match(&project) { project } else { String::new() },
        },
        apps: clean_apps(s.get("apps")),
        games: GameSettings {
            on: is_true(games.and_then(|x| x.get("on"))),
            stop: is_true(games.and_then(|x| x.get("stop"))),
            extra: clean_programs(games.and_then(|x| x.get("extra"))),
            not: clean_programs(games.and_then(|x| x.get("not"))),
        },
        mail: MailSettings { cloud: is_true(mail.and_then(|m| m.get("cloud"))), signatures },
        theme: clean_theme(s.get("theme").unwrap_or(&Value::Null)),
        start: StartSettings {
            show: st
                .and_then(|x| x.get("show"))
                .and_then(Value::as_str)
                .and_then(StartShow::parse)
                .unwrap_or(d.start.show),
            project: if re!(r"^[\w-]{6,40}$").is_match(&start_project) { start_project } else { String::new() },
            app: str(st.and_then(|x| x.get("app")), 300),
        },
    }
}
/// `x || 0` for a number (NaN and 0 alike give 0).
fn or0(n: f64) -> f64 {
    if n.is_nan() { 0.0 } else { n }
}
