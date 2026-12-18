// Strata as its tools need it: the chats working with its model (and the guard for them), how it stands, and the
// context size and thinking a model says.
use super::helpers::{THINKING, k_tokens, text, thinking_label, yes};
use crate::base::*;
use crate::own::OwnContext;
use crate::own::reach::reach;
use crate::own::tools::{Args, refused};
use crate::refuse;
use crate::store::chat_info;
use serde::Deserialize;

/// The chats at work with a Strata model right now (a turn whose model isn't known counts: it may be one).
pub fn on_strata() -> Vec<(String, String)> {
    (reach().runs)()
        .into_iter()
        .filter(|r| {
            matches!(r.state.as_str(), "working" | "waiting")
                && r.model.as_deref().is_none_or(|m| m.is_empty() || m.starts_with("strata::"))
        })
        .map(|r| {
            let title = chat_info(&r.chat_id).map_or_else(|| "a chat".to_string(), |c| c.title.clone());
            let title = if title.is_empty() { "a chat".into() } else { title };
            (r.chat_id, title)
        })
        .collect()
}
pub fn said_chats(list: &[(String, String)], me: &str) -> String {
    list.iter()
        .map(|(id, title)| if id == me { "this very chat".to_string() } else { format!("\"{title}\"") })
        .collect::<Vec<_>>()
        .join(", ")
}
/// Refused while chats work with Strata's model, unless the user's words said to go ahead.
pub fn guard_busy(a: &Args, ctx: &OwnContext, doing: &str) -> Res<String> {
    let busy = on_strata();
    if busy.is_empty() {
        return Ok(String::new());
    }
    let one = busy.len() == 1;
    let said = said_chats(&busy, &ctx.chat_id);
    if !yes(a.get("even_if_working")) {
        refuse!(
            "{} working with Strata's model right now ({said}): {doing} would cut {} off mid-answer. Nothing was done. Tell the user; only if they say in their own words to do it anyway, call this again with even_if_working true.",
            if one { "A chat is".to_string() } else { format!("{} chats are", busy.len()) },
            if one { "it" } else { "them" }
        );
    }
    let mut big = said.chars();
    let said = big.next().map(|c| c.to_uppercase().chain(big).collect::<String>()).unwrap_or_default();
    Ok(format!(" {said} {} working with it right now and would be cut off.", if one { "is" } else { "are" }))
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Job {
    pub model: String,
    pub phase: String,
    pub line: String,
    pub error: String,
}
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct StrataNow {
    pub running: bool,
    pub serving: Vec<String>,
    pub busy: bool,
    pub stops_at: f64,
    pub managed: bool,
    pub job: Option<Job>,
}
pub async fn strata_now() -> Res<StrataNow> {
    let r = (reach().route)("GET", "/api/strata/now", None).await?;
    if r.status != 200 || !js::truthy(&r.body) {
        refuse!("Strata's state couldn't be read.");
    }
    serde_json::from_value(r.body).map_err(|_| refused("Strata's state couldn't be read."))
}
/// Strata is here and started from this computer; else why not.
pub fn managed(now: &StrataNow) -> Res {
    if !now.managed {
        refuse!(
            "Strata isn't installed here, or its address in Settings is another computer (its models are started there). The user can look at Settings → Local models → Strata."
        );
    }
    if let Some(j) = now.job.as_ref().filter(|j| j.phase == "running") {
        refuse!(
            "Strata is busy starting {} ({}). Wait for it; Settings → Local models → Strata shows how far it is.",
            j.model,
            j.line
        );
    }
    Ok(())
}

/// A context size as the model says it ("128k", "1M", 131072); None when none was said.
pub fn context_of(v: Option<&Value>) -> Res<Option<i64>> {
    let s = re!(r"[\s,_]").replace_all(&text(v, 20).to_lowercase(), "").into_owned();
    let s = re!(r"tokens?$").replace(&s, "").into_owned();
    if s.is_empty() {
        return Ok(None);
    }
    let Some(m) = re!(r"^(\d+(?:\.\d+)?)(k|m)?$").captures(&s) else {
        refuse!("\"{}\" isn't a context size: say it like 32k, 128k, 256k or 1M.", text(v, 20));
    };
    let k = match m.get(2).map(|x| x.as_str()) {
        Some("m") => 1_048_576.0,
        Some("k") => 1024.0,
        _ => 1.0,
    };
    let t = (m[1].parse::<f64>().unwrap_or(0.0) * k).round() as i64;
    if !(4096..=8_388_608).contains(&t) {
        refuse!("Strata's context is 4k to 8192k tokens.");
    }
    Ok(Some(t))
}
pub fn thinking_of(v: Option<&Value>) -> Res<Option<String>> {
    let s = text(v, 20).to_lowercase();
    if s.is_empty() {
        return Ok(None);
    }
    let hit = THINKING.iter().find(|(k, label)| *k == s || label.to_lowercase() == s || (*k == "xhigh" && s == "most"));
    match hit {
        Some((k, _)) => Ok(Some(k.to_string())),
        None => refuse!("Strata's thinking is one of Off, Low, High or Most, not \"{}\".", text(v, 20)),
    }
}
pub fn with_what(ctx_t: i64, effort: &str) -> String {
    format!("context {}, thinking {}", k_tokens(ctx_t), thinking_label(effort))
}
