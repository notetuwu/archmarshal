// What the server and Settings → Updates say to each other about versions: the installed one, a newer one on GitHub,
// installing it, and what changed in each (read from the git history when the page is built, scripts/changelog.mjs).
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ChangeGroup {
    pub head: String,
    pub points: Vec<String>,
}
/// One change (a commit): its subject, an introduction, and its points, grouped under small headings.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Change {
    pub subject: String,
    pub intro: String,
    pub groups: Vec<ChangeGroup>,
}
/// A version and what changed in it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Release {
    pub version: String,
    pub date: String,
    pub changes: Vec<Change>,
}
str_enum! {
    /// installer: Windows, installed with the setup; portable: the Windows zip; mac: the .app swapped for the new
    /// one; linux: the folder swapped for the new one; manual: download it yourself.
    pub enum UpdateMode { Installer = "installer", Portable = "portable", Mac = "mac", Linux = "linux", Manual = "manual" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Asset {
    pub name: String,
    pub url: String,
    pub size: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub sha256: Option<String>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub latest: String,
    pub newer: bool,
    pub notes_url: String,
    pub mode: UpdateMode,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub asset: Option<Asset>,
    /// When GitHub was last asked successfully (ms).
    pub checked_at: i64,
}
str_enum! {
    pub enum UpdatePhase { Idle = "idle", Downloading = "downloading", Installing = "installing", Error = "error" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct UpdateStatus {
    pub phase: UpdatePhase,
    pub received: i64,
    pub total: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub error: Option<String>,
}
/// GET /api/update.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateState {
    pub version: String,
    /// Only the installed app updates itself; a copy run from its folder (npm start, the live copy) doesn't.
    pub packaged: bool,
    pub mode: UpdateMode,
    pub info: Option<UpdateInfo>,
    /// Why the last check failed ("" when it didn't).
    pub error: String,
    /// The automatic check (hourly) is on.
    pub auto: bool,
    pub status: UpdateStatus,
    /// GitHub asked to wait: no check before this (ms; 0: none).
    pub wait_until: i64,
    /// The first start after an update: the version it came from, until the page has shown what's new.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub updated_from: Option<String>,
}

/// Above 0 when `a` is newer than `b`, below when older, 0 when the same.
pub fn compare_versions(a: &str, b: &str) -> f64 {
    let part = |s: &str, i: usize| {
        let n = s.split('.').nth(i).map_or(0.0, |p| crate::base::js::number(&serde_json::Value::String(p.into())));
        if n.is_nan() || n == 0.0 { 0.0 } else { n }
    };
    for i in 0..3 {
        let (x, y) = (part(a, i), part(b, i));
        if x != y {
            return x - y;
        }
    }
    0.0
}
