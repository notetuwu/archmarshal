// What a turn in conversation mode carries, read from a request's body.
use crate::base::*;
use crate::shared::manner::{MannerTurn, manner_of};

/// What a turn in conversation mode carries: the work model the tasks are run by, for a turn that is news about a
/// task (not the person speaking) that task, the manner it's spoken in (shared/manner; none: Plain), and whether the
/// model thinks before it answers (false: it's told not to, and its thinking is left out of the chat).
#[derive(Clone, Debug, Default)]
pub struct TalkTurn {
    pub work: String,
    pub news: Option<String>,
    pub manner: Option<MannerTurn>,
    pub think: Option<bool>,
    /// How much of the conversation it keeps in mind, in tokens, before the older part is summed up (None: as in any
    /// chat).
    pub most: Option<i64>,
    /// Only talking (the Agent switch off): no tools, no tasks.
    pub just: Option<bool>,
}

/// The conversation part of a request's body, checked.
pub fn talk_of(b: &Value) -> Option<TalkTurn> {
    let t = b.get("talk").filter(|t| js::truthy(t))?;
    let work = t.get("work")?.as_str()?;
    let news = t.get("news").and_then(Value::as_str).filter(|n| re!(r"^[\w-]{1,80}$").is_match(n));
    let most = js::number(t.get("most").unwrap_or(&Value::Null));
    Some(TalkTurn {
        work: js::cut(work, 200).to_string(),
        news: news.map(str::to_string),
        manner: manner_of(t.get("manner").unwrap_or(&Value::Null)),
        think: t.get("think").and_then(Value::as_bool),
        just: (b.get("tools") == Some(&Value::Bool(false))).then_some(true),
        most: (most > 0.0).then(|| (most + 0.5).floor().clamp(4000.0, 200_000.0) as i64),
    })
}
