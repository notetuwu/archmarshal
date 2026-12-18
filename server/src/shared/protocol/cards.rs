// Cards: what a tool's result shows, described as data and drawn by the portal in the person's theme.
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Card {
    /// The small line above the title ("Route", "Money"); the app's name goes before it by itself.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub kicker: Option<String>,
    /// A name (a person, a sender) drawn as a round badge with its initials beside the title.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub avatar: Option<String>,
    /// (An app may leave it out: a card without one is still shown, and kept as it was.)
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub chips: Option<Vec<Chip>>,
    /// Big numbers side by side.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub stats: Option<Vec<Stat>>,
    /// Amounts as bars (the longest is the largest value).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub bars: Option<Vec<Bar>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub map: Option<CardMap>,
    /// A list. More than `rowsShown` (default 8): the rest fold away behind "Show all".
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub rows: Option<Vec<Row>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub rows_shown: Option<i64>,
    /// A longer text in a box that scrolls (an email, a document).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub body: Option<String>,
    /// A quiet line at the bottom, left of the buttons.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
    /// How it stands, after something was done ("Applied").
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub status: Option<Chip>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub actions: Option<Vec<Action>>,
    /// What else a card kept by an older version holds, kept as it was.
    #[serde(flatten)]
    pub rest: Map<String, Value>,
}
str_enum! {
    pub enum Tone { Ok = "ok", Warn = "warn" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Chip {
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tone: Option<Tone>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Stat {
    pub label: String,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tone: Option<Tone>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Bar {
    pub label: String,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub value: f64,
    pub text: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Row {
    /// A number or letter in a circle before the row ("1", "S").
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub badge: Option<String>,
    /// In place of a badge: a name drawn as a round badge with its initials.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub avatar: Option<String>,
    pub title: String,
    /// A web address (http or https) the title links to; it opens in a new tab.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub link: Option<String>,
    /// The title in normal weight, for a row that needs less attention than the others.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub quiet: Option<bool>,
    /// Right-aligned next to the title (a date, an amount).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub right: Option<String>,
    /// A second line as readable as the title; `lines` are greyer.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub sub: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub lines: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub chips: Option<Vec<Chip>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub actions: Option<Vec<Action>>,
}
str_enum! {
    /// "pin": a numbered pin (`n`); "start": a ring; "dot": a small dot.
    pub enum PointKind { Pin = "pin", Start = "start", Dot = "dot" }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapPoint {
    #[serde(serialize_with = "crate::shared::num::f")]
    pub lat: f64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub lng: f64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub label: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub kind: Option<PointKind>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub n: Option<i64>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct MapLine {
    #[serde(serialize_with = "crate::shared::num::pairs")]
    pub points: Vec<(f64, f64)>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub dashed: Option<bool>,
    /// Thinner and greyer (a side trip).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub quiet: Option<bool>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct CardMap {
    pub points: Vec<MapPoint>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub lines: Option<Vec<MapLine>>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct FocusPick {
    pub label: String,
    #[serde(default)]
    pub value: Value,
}
/// What a button does.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "do", rename_all = "lowercase")]
pub enum ActionDo {
    /// Show the app's page, with `target` handed to it ("portal-open" in Injected).
    Open {
        #[serde(skip_serializing_if = "Option::is_none", default)]
        target: Option<Value>,
    },
    /// Pin something as what the chat is about: `label` shows above the message box, `value` comes back in every
    /// tool call's context.focus.
    Ask { focus: FocusPick },
    /// Call one of the app's tools directly, without the model (Apply, Accept). Its result's card replaces this one.
    Call {
        tool: String,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        args: Option<Map<String, Value>>,
        #[serde(skip_serializing_if = "Option::is_none", default)]
        confirm: Option<String>,
    },
    /// Download from the app: a path on its server.
    Download { path: String },
    /// Send this as the person's next message.
    Say { text: String },
}
/// A button, on a card or on one of its rows.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Action {
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub primary: Option<bool>,
    #[serde(flatten)]
    pub act: ActionDo,
}
