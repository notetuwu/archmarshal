// A Gemini key's exact limits per model, read from its Google Cloud project (with the Google account connected for
// that), and what the portal used of them today. The trip planner's server/ai/gemini-quotas.ts, moved here.
use crate::base::*;
use crate::google::{TokenFor, client_for_copy, cloud_account, gmail_token};
use crate::shared::num;
use crate::shared::types::CloudId;
use crate::usage::{gemini_used, quota_day};
use serde::Serialize;
use std::cell::RefCell;
use std::collections::HashMap;
use std::time::Duration;

const USAGE: &str = "https://serviceusage.googleapis.com/v1beta1";
const BILLING: &str = "https://cloudbilling.googleapis.com/v1";
const SERVICE: &str = "generativelanguage.googleapis.com";
/// None: none on this tier; -1: unlimited.
type Limit = Option<f64>;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelLimit {
    pub model: String,
    /// Left out: not listed. null: none on this tier.
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "lim")]
    pub per_day: Option<Limit>,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "lim")]
    pub per_minute: Option<Limit>,
    /// Requests the portal sent today (only its own are known).
    pub used: i64,
}
fn lim<S: serde::Serializer>(v: &Option<Limit>, s: S) -> Result<S::Ok, S::Error> {
    num::opt(&v.flatten(), s)
}
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GeminiLimits {
    pub project: String,
    /// Billing is on for the project (None: couldn't be read).
    pub billing: Option<bool>,
    pub models: Vec<ModelLimit>,
    /// When Gemini's day starts afresh.
    pub resets_at: i64,
}
#[derive(Clone, Debug, Serialize)]
pub struct GeminiView {
    pub limits: Option<GeminiLimits>,
    pub note: String,
}

/// A model's limit in the quota list, which names models without "-preview" and the like; None: not listed.
fn limit_for(list: &HashMap<String, Limit>, model: &str) -> Option<Limit> {
    let names = [
        model.to_string(),
        re!(r"-preview(-[\w.-]+)?$").replace(model, "").into_owned(),
        re!(r"-(exp|experimental)(-[\w.-]+)?$").replace(model, "").into_owned(),
        re!(r"-\d{3}$").replace(model, "").into_owned(),
    ];
    names.iter().find_map(|n| list.get(n).copied())
}

/// The project the key's limits are read from: the one entered, else the sign-in ID's own (a Google client ID starts
/// with its project's number).
pub fn gemini_project() -> String {
    let entered = crate::store::read_settings().ai.gemini_project.clone();
    if !entered.is_empty() {
        return entered;
    }
    let id = client_for_copy().map(|c| c.id).unwrap_or_default();
    re!(r"^(\d{6,20})-").captures(&id).map(|c| c[1].to_string()).unwrap_or_default()
}

/// What Google said, in words that say what to do.
fn explain(what: &str, status: u16, json: &Value, project: &str) -> String {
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
fn read_quotas(metrics: &[Value], billing: Option<bool>) -> [HashMap<String, Limit>; 2] {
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

async fn cloud_get(email: &str, url: &str) -> Res<(u16, Value)> {
    let token = gmail_token(email, TokenFor::Cloud).await?.token;
    let r = client::http().get(url).bearer_auth(token).timeout(Duration::from_secs(30));
    let res = r.send().await.map_err(crate::ai::fetch_err)?;
    let status = res.status().as_u16();
    let json = res.bytes().await.ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(json!({}));
    Ok((status, json))
}

thread_local! {
    static KEPT: RefCell<Option<(i64, String, GeminiView)>> = const { RefCell::new(None) };
}
async fn gemini(fresh: bool) -> GeminiView {
    let (email, project) = (cloud_account(), gemini_project());
    if email.is_empty() {
        return GeminiView {
            limits: None,
            note: "To see this key's exact limits, connect a Google account with its Google Cloud projects (Settings → Accounts): the one that owns the key's project.".into(),
        };
    }
    if project.is_empty() {
        return GeminiView { limits: None, note: "Enter the Google Cloud project your Gemini key is in.".into() };
    }
    let key = format!("{email}|{project}");
    if !fresh
        && let Some(v) =
            KEPT.with_borrow(|k| k.as_ref().filter(|k| k.1 == key && js::now() - k.0 < 600_000).map(|k| k.2.clone()))
    {
        return v;
    }
    let view = read(&email, &project).await.unwrap_or_else(|e| GeminiView { limits: None, note: e.message });
    KEPT.set(Some((js::now(), key, view.clone())));
    view
}
async fn read(email: &str, project: &str) -> Res<GeminiView> {
    let (status, b) = cloud_get(email, &format!("{BILLING}/projects/{project}/billingInfo")).await?;
    let billing = (status == 200).then(|| b.get("billingEnabled") == Some(&Value::Bool(true)));
    let mut metrics: Vec<Value> = vec![];
    let mut page = String::new();
    loop {
        let more = if page.is_empty() { String::new() } else { format!("&pageToken={}", js::encode(&page)) };
        let url = format!("{USAGE}/projects/{project}/services/{SERVICE}/consumerQuotaMetrics?pageSize=200{more}");
        let (s, mut j) = cloud_get(email, &url).await?;
        if s != 200 {
            bail!("{}", explain("Service Usage", s, &j, project));
        }
        if let Some(Value::Array(m)) = j.get_mut("metrics").map(Value::take) {
            metrics.extend(m);
        }
        page = j.get("nextPageToken").filter(|p| js::truthy(p)).map(js::text).unwrap_or_default();
        if page.is_empty() {
            break;
        }
    }
    let [per_day, per_minute] = read_quotas(&metrics, billing);
    drop(metrics);
    // Only the models this key can use, and of those the ones this tier allows any requests for.
    let mine = crate::ai::key_models(CloudId::Gemini).await.unwrap_or_default();
    let mut models: Vec<ModelLimit> = mine
        .into_iter()
        .map(|model| ModelLimit {
            per_day: limit_for(&per_day, &model),
            per_minute: limit_for(&per_minute, &model),
            model,
            used: 0,
        })
        .filter(|m| m.per_day.flatten().is_some() || m.per_minute.flatten().is_some())
        .collect();
    models.sort_by(|a, b| crate::ai::locale_compare(&a.model, &b.model));
    let note = if status == 200 { String::new() } else { explain("Cloud Billing", status, &b, project) };
    Ok(GeminiView { limits: Some(GeminiLimits { project: project.into(), billing, models, resets_at: 0 }), note })
}
/// The same, with what was used today filled in (that changes with every request, the limits don't).
pub async fn gemini_now(fresh: bool) -> GeminiView {
    let mut v = gemini(fresh).await;
    if let Some(l) = &mut v.limits {
        l.resets_at = quota_day(None).reset_at;
        for m in &mut l.models {
            m.used = gemini_used(&m.model);
        }
    }
    v
}
