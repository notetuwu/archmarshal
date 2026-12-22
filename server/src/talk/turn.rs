// What a turn in conversation mode carries, read from a request's body.
use crate::base::*;
use crate::shared::manner::{MannerTurn, manner_of};

/// What the model writes when nothing needs saying: never shown or spoken (chat/quiet.rs).
pub const QUIET: &str = "[quiet]";

/// How often it replies (Settings → Conversation mode).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Replies {
    #[default]
    Always,
    /// Only to what needs a reply: not to say that something the person can see was done.
    Needed,
    /// Only to questions, and when something needs their OK or failed.
    Rarely,
}
impl Replies {
    /// What the model is told of it ("" for Always).
    pub fn words(self) -> String {
        let when = match self {
            Replies::Always => return String::new(),
            Replies::Needed => {
                "The user wants a reply only when one is needed. Needed: an answer to a question, something they can't see for themselves (what you found, that a background task started), a question you must ask, something that failed. Not needed: that you did something they can see (a window moved, an app or a page opened, a click), or an answer to a remark, a thank you, or thinking aloud."
            }
            Replies::Rarely => {
                "The user wants you to stay quiet unless you must speak: only to answer a question they asked, to ask for an OK you need, or to say that something failed. Everything else you do without a word."
            }
        };
        format!(
            "{when} When no reply is needed, write exactly {QUIET} and nothing else: it isn't spoken. Never \"Done\", \"Okay\" or \"Got it\" by itself. This wins over your manner. When you're asked for an OK by a tool, always ask the user aloud."
        )
    }
}

/// What a turn in conversation mode carries: the work model the tasks are run by, for a turn that is news about a
/// task (not the person speaking) that task, the manner it's spoken in (shared/manner; none: Plain), and whether the
/// model thinks before it answers (false: it's told not to, and its thinking is left out of the chat).
#[derive(Clone, Debug, Default)]
pub struct TalkTurn {
    pub work: String,
    pub news: Option<String>,
    pub manner: Option<MannerTurn>,
    pub replies: Replies,
    pub think: Option<bool>,
    /// How much of the conversation it keeps in mind, in tokens, before the older part is summed up (None: as in any
    /// chat).
    pub most: Option<i64>,
    /// Only talking (the Agent switch off): no tools, no tasks.
    pub just: Option<bool>,
}
impl TalkTurn {
    /// Whether it may leave a reply out: not when it tells of a task's news.
    pub fn may_be_quiet(&self) -> bool {
        self.replies != Replies::Always && self.news.as_deref().is_none_or(str::is_empty)
    }
}

/// The conversation part of a request's body, checked.
pub fn talk_of(b: &Value) -> Option<TalkTurn> {
    let t = b.get("talk").filter(|t| js::truthy(t))?;
    let work = t.get("work")?.as_str()?;
    let news = t.get("news").and_then(Value::as_str).filter(|n| re!(r"^[\w-]{1,80}$").is_match(n));
    let most = js::number_of(t.get("most"));
    Some(TalkTurn {
        work: js::cut(work, 200).to_string(),
        news: news.map(str::to_string),
        replies: match t.get("replies").and_then(Value::as_str) {
            Some("needed") => Replies::Needed,
            Some("rarely") => Replies::Rarely,
            _ => Replies::Always,
        },
        manner: manner_of(t.get("manner").unwrap_or(&Value::Null)),
        think: t.get("think").and_then(Value::as_bool),
        just: (b.get("tools") == Some(&Value::Bool(false))).then_some(true),
        most: (most > 0.0).then(|| (most + 0.5).floor().clamp(4000.0, 200_000.0) as i64),
    })
}
