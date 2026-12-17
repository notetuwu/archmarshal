// Reading Google's answers about a Gemini key's project: its quota list into limits per model, and its errors into
// words that say what to do.
use crate::base::*;
use std::collections::HashMap;

/// None: none on this tier; -1: unlimited.
pub type Limit = Option<f64>;

/// A model's limit in the quota list, which names models without "-preview" and the like; None: not listed.
pub fn limit_for(list: &HashMap<String, Limit>, model: &str) -> Option<Limit> {
    let names = [
        model.to_string(),
        re!(r"-preview(-[\w.-]+)?$").replace(model, "").into_owned(),
        re!(r"-(exp|experimental)(-[\w.-]+)?$").replace(model, "").into_owned(),
        re!(r"-\d{3}$").replace(model, "").into_owned(),
    ];
    names.iter().find_map(|n| list.get(n).copied())
}

/// What Google said, in words that say what to do.
pub fn explain(what: &str, status: u16, json: &Value, project: &str) -> String {
    let msg = json.pointer("/error/message").filter(|m| js::truthy(m)).map(js::text).unwrap_or_default();
    let details = json.pointer("/error/details").filter(|d| js::truthy(d)).cloned().unwrap_or(json!([]));
    let all = format!("{msg} {}", js::json(&details));
    if re!(r"(?i)insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT").is_match(&all) {
        return "The Google sign-in doesn't allow this yet. Sign in again (Settings → Accounts) and tick every box on Google's page.".into();
    }
    if re!(r"(?i)SERVICE_DISABLED|has not been used|is disabled").is_match(&all) {
        return format!(
            "The {what} API isn't switched on for project {project}. Switch it on in the Google Cloud Console, wait a minute, then look again."
        );
    }
    if status == 403 {
        let said = js::cut(&msg, 120);
        let said = if said.is_empty() { "permission denied" } else { said };
        return format!(
            "This Google account may not read project {project} ({said}). Is it the project of your Gemini key, and are you signed in with its owner?"
        );
    }
    if status == 404 {
        return format!("Google has no project {project}. Check the project entered here.");
    }
    let more = if msg.is_empty() { String::new() } else { format!(": {}", js::cut(&msg, 160)) };
    format!("{what}: Google answered {status}{more}")
}

/// Reads the quota list (Service Usage's metrics) into requests a day and a minute per model, for the tier that applies.
pub fn read_quotas(metrics: &[Value], billing: Option<bool>) -> [HashMap<String, Limit>; 2] {
    let (mut per_day, mut per_minute) = (HashMap::new(), HashMap::new());
    let free = billing != Some(true);
    for m in metrics {
        let metric = m.get("metric").filter(|x| js::truthy(x)).map(js::text).unwrap_or_default();
        let metric = metric.rsplit('/').next().unwrap_or("");
        // Requests to generate content per model, not tokens, grounding, files…
        if metric.contains("free_tier") != free
            || !re!(r"^generate_(content_(free_tier_|paid_tier_(\d_)?)?requests|requests_per_model(_per_day)?)$")
                .is_match(metric)
        {
            continue;
        }
        for l in m.get("consumerQuotaLimits").and_then(Value::as_array).into_iter().flatten() {
            let unit = l.get("unit").filter(|x| js::truthy(x)).map(js::text).unwrap_or_default();
            if !unit.contains("{model}") {
                continue;
            }
            let into = if unit.contains("/d/") {
                &mut per_day
            } else if unit.contains("/min/") {
                &mut per_minute
            } else {
                continue;
            };
            for b in l.get("quotaBuckets").and_then(Value::as_array).into_iter().flatten() {
                let Some(model) = b.pointer("/dimensions/model").filter(|x| js::truthy(x)).map(js::text) else {
                    continue;
                };
                let n = b.get("effectiveLimit").filter(|v| !v.is_null()).map_or(0.0, js::number);
                let value: Limit = (n.is_finite() && n != 0.0).then_some(n);
                // Several paid metrics may list the same model: the largest is what the project gets at least.
                let had = into.get(&model).copied();
                if had.is_none() || value.unwrap_or(0.0) > had.flatten().unwrap_or(0.0) || value == Some(-1.0) {
                    into.insert(model, value);
                }
            }
        }
    }
    [per_day, per_minute]
}

