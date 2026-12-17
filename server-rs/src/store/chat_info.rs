// What a chat is without its messages (ChatInfo): the little the lists, the left bar and the tools read of every chat,
// worked out from a whole chat once, so it can be kept in memory (chat_index.rs) while the chat stays on disk. A chat
// is read for it by `Light` (light.rs), which skips the big parts of a chat file.
use super::light::Seen;
use crate::base::js;
use crate::shared::loops::LoopStatus;
use crate::shared::projects::{ChatPlace, HelperSeen, LastFrom, LastSaid};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatInfo {
    pub id: String,
    pub title: String,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub project: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub place: Option<ChatPlace>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub color: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub started_by: Option<String>,
    /// Its loop's status (Keep going), when it has a loop.
    #[serde(skip_serializing_if = "Option::is_none", default, rename = "loop")]
    pub loop_status: Option<LoopStatus>,
    /// The model of its last answer that names one.
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub model: Option<String>,
    /// The last thing said in it, as one line (ProjectSummary).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub last: Option<LastSaid>,
    /// The helpers of its answers, the latest last, at most 12 (the left bar shows those of the last two weeks).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub helpers: Option<Vec<HelperSeen>>,
    /// Its last answer was still being written when it was saved (cut off if the server stopped then).
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub writing: Option<bool>,
}

/// A message as the info needs it (from a whole chat, or a light one).
pub trait MessageSeen {
    fn assistant(&self) -> bool;
    /// Its own text, when it has one that isn't empty.
    fn text(&self) -> Option<&str>;
    /// The texts of its text parts.
    fn part_texts(&self) -> Vec<&str>;
    /// Its helpers' steps (the Task tool's, not asking or denied): id, name or label.
    fn helpers(&self) -> Vec<(&str, &str)>;
    fn model(&self) -> Option<&str>;
    /// `at`, 0 when it has none.
    fn at(&self) -> i64;
    fn from_chat(&self) -> bool;
    fn writing(&self) -> bool;
    fn cut(&self) -> bool;
}

/// The words of each message, for searching.
pub fn texts_of<M: MessageSeen>(messages: &[M]) -> Vec<String> {
    messages.iter().map(|m| m.text().map_or_else(|| m.part_texts().join(" "), String::from)).collect()
}

pub fn info_of<M: MessageSeen>(c: Seen, messages: &[M]) -> ChatInfo {
    let model = messages.iter().rev().find(|m| m.assistant() && m.model().is_some_and(|x| !x.is_empty()));
    let helpers = helpers_of(messages, c.updated_at);
    let end = messages.last();
    ChatInfo {
        last: last_of(messages, c.updated_at),
        id: c.id,
        title: c.title,
        created_at: c.created_at,
        updated_at: c.updated_at,
        project: c.project.filter(|p| !p.is_empty()),
        place: c.place,
        color: c.color,
        started_by: c.started_by.filter(|p| !p.is_empty()),
        loop_status: c.loop_status,
        model: model.and_then(|m| m.model()).map(String::from),
        helpers: (!helpers.is_empty()).then_some(helpers),
        writing: end.is_some_and(|m| m.assistant() && m.writing()).then_some(true),
    }
}

/// The helpers (Claude's subagents, the Task tool's steps) a chat's answers had, the latest last, at most 12.
fn helpers_of<M: MessageSeen>(messages: &[M], updated_at: i64) -> Vec<HelperSeen> {
    let mut out = Vec::new();
    for m in messages.iter().filter(|m| m.assistant()) {
        let at = if m.at() != 0 { m.at() } else { updated_at };
        for (id, name) in m.helpers() {
            out.push(HelperSeen { id: id.into(), name: js::cut(name, 100).into(), at });
        }
    }
    let from = out.len().saturating_sub(12);
    out.split_off(from)
}

/// The last thing said in a chat, as one line: its last paragraph that isn't code, without the marks of markdown.
fn last_of<M: MessageSeen>(messages: &[M], updated_at: i64) -> Option<LastSaid> {
    for m in messages.iter().rev() {
        let raw = m.text().map_or_else(|| m.part_texts().join("\n\n"), String::from);
        let raw = re!(r"```[\s\S]*?(```|$)").replace_all(&raw, " ");
        let text = re!(r"\n\s*\n")
            .split(&raw)
            .map(|x| js::one_line(&re!(r"[#>*_`|]+").replace_all(x, " ")))
            .filter(|x| !x.is_empty())
            .last()
            .unwrap_or_default();
        if text.is_empty() && !m.cut() {
            continue;
        }
        return Some(LastSaid {
            text: js::cut(&text, 240).to_string(),
            from: if m.from_chat() {
                LastFrom::Chat
            } else if m.assistant() {
                LastFrom::Assistant
            } else {
                LastFrom::User
            },
            at: if m.at() != 0 { m.at() } else { updated_at },
            cut: m.cut().then_some(true),
        });
    }
    None
}
