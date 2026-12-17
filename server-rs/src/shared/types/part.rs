// A part of a message (text, thinking, a tool's call, research, a code step, a message picked up midway), and how
// it's read: leniently, as JSON.parse was. A part of a type this server doesn't know, or one that doesn't have the
// shape its type says, is kept as it was (`Other`) and written back unchanged.
use super::parts::{Made, Picture, Research};
use crate::shared::code::CodeStep;
use crate::shared::protocol::Card;
use serde::ser::SerializeMap;
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;

str_enum! {
    /// "asking": one of Archmarshal's own tools (server/own/tools/) waits for the person's OK, `ask` saying for what.
    pub enum ToolStatus { Running = "running", Asking = "asking", Done = "done", Error = "error" }
}
tag!(ToolTag, "tool");
/// An app's tool called in an answer: what it's called, how it went, and the card it showed.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct ToolPart {
    #[serde(rename = "type", default)]
    pub tag: ToolTag,
    pub id: String,
    pub app: String,
    pub name: String,
    pub label: String,
    pub status: ToolStatus,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub note: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub card: Option<Card>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub ask: Option<String>,
    /// What it made, offered to open.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub made: Option<Made>,
    /// The pictures it took of the person's screen (server/own/screen.ts), as the model got them.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub shots: Option<Vec<Picture>>,
    /// In conversation mode: what's said aloud for it when the model wrote nothing before calling it.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub say: Option<String>,
}
tag!(QueuedTag, "queued");
/// A message of the person's that was picked up in the middle of this answer (sent while it was being written).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct QueuedPart {
    #[serde(rename = "type", default)]
    pub tag: QueuedTag,
    pub id: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub images: Option<Vec<Picture>>,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Part {
    Text {
        text: String,
    },
    /// The older messages were summarized here to make room (the summary is what the model keeps of them).
    Summary {
        text: String,
    },
    Thinking {
        text: String,
    },
    Tool(ToolPart),
    Research(Research),
    /// Code mode: one thing the harness did in the folder (shared/code.rs).
    Code(CodeStep),
    Queued(QueuedPart),
    /// One this server can't read: kept as it was.
    Other(Value),
}

impl Part {
    /// Its `type` ("" for one that has none).
    pub fn kind(&self) -> &str {
        match self {
            Part::Text { .. } => "text",
            Part::Summary { .. } => "summary",
            Part::Thinking { .. } => "thinking",
            Part::Tool(_) => "tool",
            Part::Research(_) => "research",
            Part::Code(_) => "code",
            Part::Queued(_) => "queued",
            Part::Other(v) => v.get("type").and_then(Value::as_str).unwrap_or(""),
        }
    }
    pub fn text(text: impl Into<String>) -> Part {
        Part::Text { text: text.into() }
    }
}

impl Serialize for Part {
    fn serialize<S: Serializer>(&self, s: S) -> Result<S::Ok, S::Error> {
        let plain = |s: S, kind: &str, text: &str| {
            let mut m = s.serialize_map(Some(2))?;
            m.serialize_entry("type", kind)?;
            m.serialize_entry("text", text)?;
            m.end()
        };
        match self {
            Part::Text { text } => plain(s, "text", text),
            Part::Summary { text } => plain(s, "summary", text),
            Part::Thinking { text } => plain(s, "thinking", text),
            Part::Tool(p) => p.serialize(s),
            Part::Research(p) => p.serialize(s),
            Part::Code(p) => p.serialize(s),
            Part::Queued(p) => p.serialize(s),
            Part::Other(v) => v.serialize(s),
        }
    }
}

#[derive(Deserialize)]
struct Plain {
    text: String,
}
impl<'de> Deserialize<'de> for Part {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Part, D::Error> {
        Ok(read(Value::deserialize(d)?))
    }
}
/// A part from what was read, or Other when it isn't one this server knows the shape of.
fn read(v: Value) -> Part {
    let known = match v.get("type").and_then(Value::as_str).unwrap_or("") {
        "text" => Plain::deserialize(&v).ok().map(|p| Part::Text { text: p.text }),
        "summary" => Plain::deserialize(&v).ok().map(|p| Part::Summary { text: p.text }),
        "thinking" => Plain::deserialize(&v).ok().map(|p| Part::Thinking { text: p.text }),
        "tool" => ToolPart::deserialize(&v).ok().map(Part::Tool),
        "research" => Research::deserialize(&v).ok().map(Part::Research),
        "code" => CodeStep::deserialize(&v).ok().map(Part::Code),
        "queued" => QueuedPart::deserialize(&v).ok().map(Part::Queued),
        _ => None,
    };
    known.unwrap_or(Part::Other(v))
}
