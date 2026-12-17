// A chat as the index reads it: only what ChatInfo needs, every field taken as whatever it is (so a chat JSON.parse
// would have read is read here too), and the rest of the file (step outputs, the model's history) skipped unread.
use super::chat_info::MessageSeen;
use crate::shared::code::{StepKind, StepStatus};
use crate::shared::loops::LoopStatus;
use crate::shared::projects::ChatPlace;
use crate::shared::types::{Chat, ChatMessage, Part, Role};
use serde::Deserialize;
use serde_json::Value;

/// What ChatInfo takes of a chat besides its messages.
pub struct Seen {
    pub id: String,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
    pub project: Option<String>,
    pub place: Option<ChatPlace>,
    pub color: Option<i64>,
    pub started_by: Option<String>,
    pub loop_status: Option<LoopStatus>,
}
impl Seen {
    pub fn of(c: &Chat) -> Seen {
        Seen {
            id: c.id.clone(),
            title: c.title.clone(),
            created_at: c.created_at,
            updated_at: c.updated_at,
            project: c.project.clone(),
            place: c.place.clone(),
            color: c.color,
            started_by: c.started_by.clone(),
            loop_status: c.r#loop.as_ref().map(|l| l.status),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Light {
    #[serde(default)]
    id: Value,
    #[serde(default)]
    title: Value,
    #[serde(default)]
    created_at: Value,
    #[serde(default)]
    updated_at: Value,
    #[serde(default)]
    project: Value,
    #[serde(default)]
    place: Value,
    #[serde(default)]
    color: Value,
    #[serde(default)]
    started_by: Value,
    #[serde(default, rename = "loop")]
    lp: Option<LoopLight>,
    pub messages: Vec<MessageLight>,
}
#[derive(Deserialize)]
struct LoopLight {
    #[serde(default)]
    status: Value,
}
#[derive(Deserialize)]
pub struct MessageLight {
    #[serde(default)]
    role: Value,
    #[serde(default)]
    text: Value,
    #[serde(default)]
    parts: Option<Vec<PartLight>>,
    #[serde(default)]
    model: Value,
    #[serde(default)]
    at: Value,
    #[serde(default)]
    from: Value,
    #[serde(default)]
    writing: Value,
    #[serde(default)]
    cut: Value,
}
#[derive(Deserialize)]
struct PartLight {
    #[serde(default, rename = "type")]
    kind_of: Value,
    #[serde(default)]
    text: Value,
    #[serde(default)]
    id: Value,
    #[serde(default)]
    tool: Value,
    #[serde(default)]
    kind: Value,
    #[serde(default)]
    status: Value,
    #[serde(default)]
    name: Value,
    #[serde(default)]
    label: Value,
}

fn whole(v: &Value) -> i64 {
    v.as_f64().map_or(0, |n| n as i64)
}
fn string(v: &Value) -> Option<String> {
    v.as_str().map(String::from)
}
impl Light {
    pub fn seen(&mut self) -> Seen {
        Seen {
            id: crate::base::js::text(&self.id),
            title: string(&self.title).unwrap_or_default(),
            created_at: whole(&self.created_at),
            updated_at: whole(&self.updated_at),
            project: string(&self.project),
            place: serde_json::from_value(self.place.take()).ok(),
            color: self.color.as_f64().map(|n| n as i64),
            started_by: string(&self.started_by),
            loop_status: self.lp.as_ref().and_then(|l| l.status.as_str()).and_then(LoopStatus::parse),
        }
    }
}
fn name_of(p: &PartLight) -> &str {
    p.name.as_str().filter(|n| !n.is_empty()).or(p.label.as_str()).unwrap_or("")
}
fn truthy(v: &Value) -> bool {
    crate::base::js::truthy(v)
}
impl MessageSeen for MessageLight {
    fn assistant(&self) -> bool {
        self.role.as_str() == Some("assistant")
    }
    fn text(&self) -> Option<&str> {
        self.text.as_str().filter(|t| !t.is_empty())
    }
    fn part_texts(&self) -> Vec<&str> {
        let parts = self.parts.iter().flatten();
        parts.map(|p| if p.kind_of == "text" { p.text.as_str().unwrap_or("") } else { "" }).collect()
    }
    fn helpers(&self) -> Vec<(&str, &str)> {
        let helper = |p: &&PartLight| {
            p.kind_of == "code"
                && p.kind == "agent"
                && (p.tool == "Task" || p.tool == "Agent")
                && p.status != "asking"
                && p.status != "denied"
        };
        self.parts.iter().flatten().filter(helper).map(|p| (p.id.as_str().unwrap_or(""), name_of(p))).collect()
    }
    fn model(&self) -> Option<&str> {
        self.model.as_str()
    }
    fn at(&self) -> i64 {
        whole(&self.at)
    }
    fn from_chat(&self) -> bool {
        truthy(&self.from)
    }
    fn writing(&self) -> bool {
        truthy(&self.writing)
    }
    fn cut(&self) -> bool {
        truthy(&self.cut)
    }
}

impl MessageSeen for ChatMessage {
    fn assistant(&self) -> bool {
        self.role == Role::Assistant
    }
    fn text(&self) -> Option<&str> {
        self.text.as_deref().filter(|t| !t.is_empty())
    }
    fn part_texts(&self) -> Vec<&str> {
        self.parts.iter().flatten().map(|p| if let Part::Text { text } = p { text.as_str() } else { "" }).collect()
    }
    fn helpers(&self) -> Vec<(&str, &str)> {
        let mut out = Vec::new();
        for p in self.parts.iter().flatten() {
            if let Part::Code(x) = p {
                if x.kind == StepKind::Agent
                    && (x.tool == "Task" || x.tool == "Agent")
                    && !matches!(x.status, StepStatus::Asking | StepStatus::Denied)
                {
                    out.push((x.id.as_str(), x.name.as_deref().filter(|n| !n.is_empty()).unwrap_or(&x.label)));
                }
            }
        }
        out
    }
    fn model(&self) -> Option<&str> {
        self.model.as_deref()
    }
    fn at(&self) -> i64 {
        self.at
    }
    fn from_chat(&self) -> bool {
        self.from.is_some()
    }
    fn writing(&self) -> bool {
        self.writing == Some(true)
    }
    fn cut(&self) -> bool {
        self.cut == Some(true)
    }
}
