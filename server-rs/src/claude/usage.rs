// The plan's limits as Claude Code's own /usage shows them, read in plain shape, and the warning they make for the chat.
use super::control::control;
use super::{Notice, PlanExtra, PlanUsage, UsageLimit};
use crate::base::task::{Shared, shared};
use crate::base::*;
use std::cell::RefCell;

/// A reset time to the minute: the CLI's differ by microseconds from one answer to the next.
fn minute(at: Option<&Value>) -> Option<i64> {
    let text = at.filter(|v| js::truthy(v)).map(js::text)?;
    let ms = chrono::DateTime::parse_from_rfc3339(js::trim(&text)).ok()?.timestamp_millis();
    (ms != 0).then(|| ((ms as f64 / 60_000.0 + 0.5).floor() as i64) * 60_000)
}
const NAMES: &[(&str, &str)] = &[
    ("five_hour", "5-hour limit"),
    ("seven_day", "weekly limit"),
    ("seven_day_opus", "weekly Opus limit"),
    ("seven_day_sonnet", "weekly Sonnet limit"),
];

/// The CLI's answer in plain shape, or None when it has no plan limits (signed in with an API key, say).
pub fn read_plan_usage(answer: &Value) -> Option<PlanUsage> {
    let r = answer.get("rate_limits").filter(|r| js::truthy(r))?;
    if answer.get("rate_limits_available") == Some(&Value::Bool(false)) {
        return None;
    }
    let mut limits = vec![];
    match r.get("limits").and_then(Value::as_array).filter(|l| !l.is_empty()) {
        Some(list) => {
            for l in list {
                let percent = l.get("percent").map_or(f64::NAN, js::number);
                if !percent.is_finite() {
                    continue;
                }
                let scope = l.pointer("/scope/model/display_name").filter(|s| js::truthy(s)).map(js::text);
                let scope = scope.unwrap_or_default();
                let name = if l.get("kind").and_then(Value::as_str) == Some("session") {
                    "5-hour limit".to_string()
                } else if !scope.is_empty() {
                    format!("weekly {scope} limit")
                } else if l.get("group").and_then(Value::as_str) == Some("weekly") {
                    "weekly limit".into()
                } else {
                    "plan limit".into()
                };
                let severity = l.get("severity").filter(|s| js::truthy(s));
                limits.push(UsageLimit {
                    name,
                    percent,
                    resets_at: minute(l.get("resets_at")),
                    model: (!scope.is_empty()).then(|| scope.to_lowercase()),
                    near: severity.is_some_and(|s| s.as_str() != Some("normal")).then_some(true),
                });
            }
        }
        None => {
            for (key, name) in NAMES {
                let Some(percent) = r.pointer(&format!("/{key}/utilization")).and_then(Value::as_f64) else { continue };
                let model = re!(r"_(opus|sonnet)$").captures(key).map(|c| c[1].to_string());
                let resets_at = minute(r.pointer(&format!("/{key}/resets_at")));
                limits.push(UsageLimit { name: name.to_string(), percent, resets_at, model, near: None });
            }
        }
    }
    if limits.is_empty() {
        return None;
    }
    let e = r.get("extra_usage").cloned().unwrap_or(Value::Null);
    let places = e.get("decimal_places").map_or(0.0, js::number);
    let unit = 10f64.powf(if places.is_nan() { 0.0 } else { places });
    let num = |k: &str| e.get(k).map_or(f64::NAN, js::number);
    let extra = (e.get("is_enabled").is_some_and(js::truthy) && num("monthly_limit") > 0.0).then(|| {
        let used = num("used_credits") / unit;
        PlanExtra {
            used: if used.is_nan() || used == 0.0 { 0.0 } else { used },
            cap: num("monthly_limit") / unit,
            currency: e.get("currency").filter(|c| js::truthy(c)).map_or_else(|| "USD".into(), js::text),
            reached: e.get("spend_limit_reached").is_some_and(js::truthy),
        }
    });
    let plan = answer.get("subscription_type").map(js::text).unwrap_or_default();
    Some(PlanUsage { plan, limits, extra })
}

/// The warning for the chat's message box, from the plan's limits: the fullest one that counts for this model, once
/// it's critical (80% used, or the service itself calls it close).
pub fn plan_notice(u: &PlanUsage, model: &str) -> Option<Notice> {
    // "default" could be any model; a limit of another model doesn't concern "opus" or "sonnet".
    let mut l: Option<&UsageLimit> = None;
    for x in &u.limits {
        let mine = x.model.as_deref().is_none_or(|m| m.is_empty() || model == "default" || m.contains(model));
        if mine && (x.near == Some(true) || x.percent >= 80.0) && l.is_none_or(|l| x.percent > l.percent) {
            l = Some(x);
        }
    }
    let l = l?;
    let url = Some("https://claude.ai/settings/usage".to_string());
    if l.percent < 100.0 {
        let text = format!("You've used {}% of your Claude {}", js::num(l.percent.floor()), l.name);
        return Some(Notice { level: "warn".into(), text, resets_at: l.resets_at, url });
    }
    // Used up, but extra usage carries on where it's on and has money left.
    let x = u.extra.as_ref().filter(|x| !x.reached && x.used < x.cap);
    let more = x.map_or_else(String::new, |x| {
        let (used, cap) = (money(x.used, &x.currency), money(x.cap, &x.currency));
        format!("; now on extra usage ({used} of {cap} spent)")
    });
    let level = if x.is_some() { "warn" } else { "out" };
    let text = format!("You've reached your Claude {}{more}", l.name);
    Some(Notice { level: level.into(), text, resets_at: l.resets_at, url })
}
/// new Intl.NumberFormat("en", { style: "currency", currency }).format(Math.max(0, n)), for the usual currencies.
pub fn money(n: f64, currency: &str) -> String {
    let n = n.max(0.0);
    let code = currency.to_uppercase();
    let (sign, places) = match code.as_str() {
        "USD" => ("$", 2),
        "EUR" => ("€", 2),
        "GBP" => ("£", 2),
        "JPY" => ("¥", 0),
        "CAD" => ("CA$", 2),
        "AUD" => ("A$", 2),
        "INR" => ("₹", 2),
        _ => ("", 2),
    };
    let scale = 10f64.powi(places);
    let rounded = (n * scale).round() / scale;
    let whole = js::grouped(rounded.trunc());
    let digits = if places == 0 {
        whole
    } else {
        format!("{whole}.{:0width$}", ((rounded.fract() * scale).round() as i64), width = places as usize)
    };
    if sign.is_empty() { format!("{code}\u{a0}{digits}") } else { format!("{sign}{digits}") }
}

thread_local! {
    static LAST: RefCell<Option<(i64, Shared<Option<PlanUsage>>)>> = const { RefCell::new(None) };
}
/// The plan's limits now (asked at most every 30 seconds: each look starts Claude Code); None when they can't be had.
pub async fn claude_plan_usage() -> Option<PlanUsage> {
    let kept = LAST.with_borrow(|l| l.as_ref().filter(|(at, _)| js::now() - at <= 30_000).map(|(_, u)| u.clone()));
    let usage = kept.unwrap_or_else(|| {
        let u = shared(async { read_plan_usage(&control("get_usage").await.unwrap_or(Value::Null)) });
        LAST.set(Some((js::now(), u.clone())));
        u
    });
    usage.await
}
/// An answer has just used some of the limits: asked again next time.
pub fn forget_plan_usage() {
    LAST.set(None);
}
