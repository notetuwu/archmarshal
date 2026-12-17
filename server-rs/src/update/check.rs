// Is there a newer release on GitHub: asked hourly when the automatic check is on, on Check now at most once a minute,
// and the state Settings → Updates shows.
use super::kept::{REPO, auto, failed, packaged, ua, version};
use super::mode::{suffix, update_mode};
use super::state::*;
use crate::base::{Fail, Res, Value, client, js, task};
use crate::shared::update::{Asset, UpdateInfo, UpdatePhase, UpdateState, UpdateStatus, compare_versions};
use std::time::Duration;

const EVERY: i64 = 3_600_000;
const MANUAL_GAP: i64 = 60_000;

/// The last update didn't go in: this is the version before, started again. Said once, in Settings → Updates. (Done
/// when the module was loaded, in the TypeScript.)
pub fn note_failed() {
    let Ok(why) = std::fs::read_to_string(failed()) else { return };
    let why = js::trim(why.strip_prefix('\u{FEFF}').unwrap_or(&why)).to_string();
    let _ = std::fs::remove_file(failed());
    STATUS.with_borrow_mut(|s| {
        s.phase = UpdatePhase::Error;
        s.error = Some(format!(
            "it couldn't be put in place ({}), so this version was started again. See logs/update.log.",
            js::cut(&why, 300)
        ));
    });
}

pub fn update_state() -> UpdateState {
    UpdateState {
        version: version(),
        packaged: packaged(),
        mode: update_mode(),
        info: INFO.with_borrow(Clone::clone),
        error: ERROR.with_borrow(Clone::clone),
        auto: auto(),
        status: STATUS.with_borrow(Clone::clone),
        wait_until: WAIT_UNTIL.get(),
        updated_from: UPDATED_FROM.with_borrow(Clone::clone),
    }
}
pub fn status() -> UpdateStatus {
    STATUS.with_borrow(Clone::clone)
}

/// The latest release; `force` (Check now) asks unless it did a minute ago, otherwise the answer of the last hour is kept.
pub async fn check_for_update(force: bool) -> Option<UpdateInfo> {
    if !packaged() {
        return None;
    }
    let now = js::now();
    let info = INFO.with_borrow(Clone::clone);
    let fresh = info.as_ref().is_some_and(|i| now - i.checked_at < EVERY);
    if now < WAIT_UNTIL.get() || (if force { now - ASKED.get() < MANUAL_GAP } else { fresh || !auto() }) {
        return info;
    }
    let job = IN_FLIGHT.with_borrow(Clone::clone).unwrap_or_else(|| {
        let job = task::shared(async {
            let info = ask().await;
            IN_FLIGHT.take();
            info
        });
        IN_FLIGHT.set(Some(job.clone()));
        job
    });
    job.await
}

/// Where to ask. (ARCHMARSHAL_UPDATE_URL: somewhere else, for trying an update against a release made up on this
/// computer.)
fn url() -> String {
    #[cfg(test)]
    if let Some(f) = FAKE.with_borrow(Clone::clone) {
        return f.url;
    }
    std::env::var("ARCHMARSHAL_UPDATE_URL")
        .ok()
        .filter(|u| !u.is_empty())
        .unwrap_or_else(|| format!("https://api.github.com/repos/{REPO}/releases/latest"))
}

async fn ask() -> Option<UpdateInfo> {
    ASKED.set(js::now());
    let answer = tokio::time::timeout(Duration::from_secs(10), latest()).await;
    match answer {
        Ok(Ok(info)) => {
            INFO.set(Some(info));
            ERROR.set(String::new());
        }
        Ok(Err(e)) => ERROR.set(e.message),
        Err(_) => ERROR.set("GitHub didn't answer. Are you online?".into()),
    }
    INFO.with_borrow(Clone::clone)
}

async fn latest() -> Res<UpdateInfo> {
    // ("Nothing changed" answers to the ETag aren't counted against GitHub's limit for this connection.)
    let mut r = client::http().get(url()).header("User-Agent", ua()).header("Accept", "application/vnd.github+json");
    let etag = ETAG.with_borrow(Clone::clone);
    if !etag.is_empty() && LAST_BODY.with_borrow(Option::is_some) {
        r = r.header("If-None-Match", etag);
    }
    // (Node's fetch says no more than this when it can't reach the server.)
    let res = r.send().await.map_err(|_| Fail::new("fetch failed"))?;
    let status = res.status().as_u16();
    let head = |name: &str| res.headers().get(name).and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
    if status == 403 || status == 429 {
        let reset = js::number(&Value::String(head("x-ratelimit-reset"))) * 1000.0;
        let now = js::now();
        WAIT_UNTIL.set(if reset > now as f64 { reset as i64 } else { now + 3_600_000 });
        bail!("GitHub asked to wait (too many requests from this connection). It's asked again later.");
    }
    if status == 404 {
        bail!("There's no release on GitHub yet.");
    }
    let rel = if status == 304 {
        LAST_BODY.with_borrow(Clone::clone).unwrap_or(Value::Null)
    } else {
        if !res.status().is_success() {
            bail!("GitHub answered HTTP {status}.");
        }
        let etag = head("etag");
        let rel: Value = serde_json::from_slice(&res.bytes().await?)?;
        ETAG.set(etag);
        LAST_BODY.set(Some(rel.clone()));
        rel
    };
    Ok(info_of(&rel, &version()))
}

/// What a release says, for this copy.
pub fn info_of(rel: &Value, current: &str) -> UpdateInfo {
    let tag = if js::truthy(&rel["tag_name"]) { js::text(&rel["tag_name"]) } else { String::new() };
    let latest = tag.strip_prefix('v').unwrap_or(&tag).to_string();
    let mode = update_mode();
    let end = suffix(mode);
    let none = vec![];
    let assets = rel["assets"].as_array().unwrap_or(&none);
    let a = if end.is_empty() { None } else { assets.iter().find(|x| js::text(&x["name"]).ends_with(&end)) };
    let asset = a.map(|a| {
        let digest = if js::truthy(&a["digest"]) { js::text(&a["digest"]) } else { String::new() };
        let sha = digest.strip_prefix("sha256:").unwrap_or(&digest).to_string();
        Asset {
            name: js::text(&a["name"]),
            url: js::text(&a["browser_download_url"]),
            size: js::number(&a["size"]) as i64,
            sha256: if sha.is_empty() { None } else { Some(sha) },
        }
    });
    UpdateInfo {
        current: current.to_string(),
        newer: !latest.is_empty() && compare_versions(&latest, current) > 0.0,
        latest,
        notes_url: js::text(&rel["html_url"]),
        mode: if asset.is_some() { mode } else { crate::shared::update::UpdateMode::Manual },
        asset,
        checked_at: js::now(),
    }
}
