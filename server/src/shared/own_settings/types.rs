// The shapes of the settings table (SETTINGS) and of what no model is offered (NEVER).
use serde::{Serialize, Serializer};

str_enum! {
    /// server: settings.json (server/store/), by `path` into Settings. route: a route of Archmarshal's own server
    /// (voice, reading aloud, suggestions in the editor, language servers, updates). browser: the browser's
    /// localStorage: the page reports it with each turn and sets it when the chat's turn says so.
    pub enum SettingWhere { Server = "server", Route = "route", Browser = "browser" }
}
str_enum! {
    pub enum SettingKind {
        Bool = "bool", Choice = "choice", Number = "number", Text = "text", Model = "model", Installed = "installed",
        Info = "info",
    }
}
str_enum! {
    /// "changes the computer": a download, or something that starts or stops a program (download_part).
    pub enum Risk { Archmarshal = "changes Archmarshal", Computer = "changes the computer" }
}
/// A choice's value: a word or a number.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Choice {
    Str(&'static str),
    Num(f64),
}
impl Serialize for Choice {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        match self {
            Choice::Str(x) => s.serialize_str(x),
            Choice::Num(n) => crate::shared::num::f(n, s),
        }
    }
}
impl Choice {
    /// Whether it is this value (as JavaScript's ===).
    pub fn is(&self, v: &serde_json::Value) -> bool {
        match self {
            Choice::Str(x) => v.as_str() == Some(x),
            Choice::Num(n) => v.as_f64() == Some(*n),
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct SettingDef {
    pub id: &'static str,
    /// In the person's words, as Settings shows it.
    pub title: &'static str,
    /// Where in Settings it is ("Chat", "Local models → Strata").
    pub place: &'static str,
    /// The entry of Settings' search (INDEX in src/Settings/) it belongs under.
    pub index: &'static str,
    #[serde(rename = "where")]
    pub at: SettingWhere,
    /// For "server": the path into Settings ("ai.strataCtx").
    #[serde(skip_serializing_if = "Option::is_none")]
    pub path: Option<&'static str>,
    pub kind: SettingKind,
    /// For "choice": [value, its word in Settings].
    #[serde(skip_serializing_if = "Option::is_none")]
    pub choices: Option<Vec<(Choice, String)>>,
    /// For "number": the least and most, and the unit it's said in.
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "crate::shared::num::opt")]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none", serialize_with = "crate::shared::num::opt")]
    pub max: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<&'static str>,
    /// For "text": the most characters.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub most: Option<i64>,
    pub risk: Risk,
    /// Only to read (nothing to set: what's there, or a check).
    #[serde(rename = "readOnly", skip_serializing_if = "Option::is_none")]
    pub read_only: Option<bool>,
    /// What it does, in a sentence, for the model.
    pub about: String,
    /// For a setting with several things of its kind (language servers): what `item` names.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub item: Option<&'static str>,
}

/// What no model is offered, in any mode: read or changed. `words` are what a request for it sounds like.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NeverDef {
    pub id: &'static str,
    pub title: &'static str,
    /// Its entry in Settings' search, when it has one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub index: Option<&'static str>,
    pub place: &'static str,
    pub why: &'static str,
    pub words: &'static [&'static str],
}
/// An entry of Settings' search that is neither in SETTINGS nor NEVER, with why.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct LeftOut {
    pub index: &'static str,
    pub place: &'static str,
    pub why: &'static str,
}

/// Choices of words: [value, its word in Settings].
pub(super) fn words(c: &[(&'static str, &str)]) -> Option<Vec<(Choice, String)>> {
    Some(c.iter().map(|&(v, w)| (Choice::Str(v), w.to_string())).collect())
}
/// Choices of numbers.
pub(super) fn numbers(c: &[(f64, &str)]) -> Option<Vec<(Choice, String)>> {
    Some(c.iter().map(|&(v, w)| (Choice::Num(v), w.to_string())).collect())
}
