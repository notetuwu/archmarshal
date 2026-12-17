// A Gemini key's exact limits per model, read from its Google Cloud project (with the Google account connected for
// that), and what the portal used of them today. The trip planner's server/ai/gemini-quotas.ts, moved here.
use super::quotas::{Limit, explain, limit_for, read_quotas};
use crate::base::*;
use crate::google::{TokenFor, client_for_copy, cloud_account, gmail_token};
use crate::shared::num;
use crate::shared::types::CloudId;
use crate::usage::{gemini_used, quota_day};
use serde::Serialize;
use std::cell::RefCell;
use std::time::Duration;

const USAGE: &str = "https://serviceusage.googleapis.com/v1beta1";
const BILLING: &str = "https://cloudbilling.googleapis.com/v1";
const SERVICE: &str = "generativelanguage.googleapis.com";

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
