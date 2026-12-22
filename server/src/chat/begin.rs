// The start of a turn: the chat it's in, named, and what a retry, an edit or news of a task changes first.
use super::history::{got_nothing, up_to};
use super::{Say, TurnRequest};
use crate::base::*;
use crate::own::note_browser;
use crate::shared::projects::FromChat;
use crate::shared::types::{Chat, ChatEvent, ModelRole, Role};
use crate::store::{new_chat, read_chat};
use crate::talk::TalkTurn;

/// Every match of a JavaScript pattern taken out (`s.replace(/…/g, "")`).
fn strip(s: &str, r: &regress::Regex) -> String {
    let mut out = String::with_capacity(s.len());
    let mut at = 0;
    for m in r.find_iter(s) {
        out.push_str(&s[at..m.range().start]);
        at = m.range().end;
    }
    out.push_str(&s[at..]);
    out
}

/// A new chat is named after its first message (without the contents of attached text files, or the references to
/// code).
fn title_of(req: &TurnRequest) -> String {
    let t = re!(r"\n*\[File: [^\]\n]+\]\n```\n[\s\S]*?\n```").replace_all(&req.text, "");
    let t = strip(&t, rx!(r"\n*\[Reference: [^\n]*\](?:\n(`{3,})[^\n]*\n[\s\S]*?\n\1)?"));
    let t = js::cut(&js::one_line(&t), 60).to_string();
    if !t.is_empty() {
        t
    } else if !req.images.is_empty() {
        "A picture".into()
    } else {
        "New chat".into()
    }
}

/// Conversation mode: news of a task is marked as coming from it (its news is said once: a turn started again from
/// this request, for what was sent meanwhile, is the person's). The turn's conversation mode as it was asked.
pub fn mark_news(req: &mut TurnRequest) -> Option<TalkTurn> {
    let talk = req.talk.clone();
    if let Some(t) = &talk
        && let Some(news) = t.news.as_deref().filter(|n| !n.is_empty())
    {
        let title = read_chat(news).map(|c| c.title).unwrap_or_else(|| "A task".into());
        req.from = Some(FromChat { chat_id: news.to_string(), title });
        req.talk = Some(TalkTurn {
            work: t.work.clone(),
            news: None,
            manner: t.manner.clone(),
            replies: t.replies,
            think: (t.think == Some(false)).then_some(false),
            most: t.most.filter(|m| *m != 0),
            just: (t.just == Some(true)).then_some(true),
        });
    }
    talk
}

/// The chat a turn is in, ready for it (the page is told which). Also gives the turn's conversation mode as it was
/// asked, before news of a task was marked as such in `req`.
pub fn open_chat(req: &mut TurnRequest, send: &Say) -> Res<(Chat, Option<TalkTurn>)> {
    let mut chat = req.chat_id.as_deref().filter(|id| !id.is_empty()).and_then(read_chat).unwrap_or_else(new_chat);
    // (A project's chat that was given a name when it was made keeps it.)
    if chat.messages.is_empty() && (chat.title.is_empty() || chat.title == "New chat") {
        chat.title = title_of(req);
    }
    if let Some(f) = &req.focus {
        chat.focus = Some(f.clone());
    }
    // A retry of a turn whose answer never came: that question and its empty or failed answer are replaced by this
    // turn, not added to — the page kept its copy of the message, so the chat must hold one of each.
    if req.retry {
        let n = chat.messages.len();
        if n >= 2
            && chat.messages[n - 1].role == Role::Assistant
            && chat.messages[n - 2].role == Role::User
            && got_nothing(&chat.messages[n - 1])
        {
            chat.messages.truncate(n - 2);
            // (And the model's history: the question and everything after it — the answer, tool results, "(no
            // answer)" — go with it; this turn's question takes their place.)
            if let Some(from) = chat.history.iter().rposition(|m| m.role == ModelRole::User) {
                chat.history.truncate(from);
            }
        }
    }
    // One of the person's earlier messages, changed and sent anew: it and everything after it go (in code mode the
    // harness goes on from the answer before it), and this turn takes their place. (Files the dropped steps changed
    // stay.)
    if let Some(at) = req.redo {
        let ok = usize::try_from(at)
            .ok()
            .and_then(|i| chat.messages.get(i))
            .is_some_and(|m| m.role == Role::User && m.from.is_none() && chat.r#loop.is_none());
        if !ok {
            bail!("That message can't be changed and sent again.");
        }
        let u = up_to(&chat, at as usize);
        chat.messages = u.messages;
        chat.history = u.history;
        chat.summary = u.summary;
        chat.summarized = u.summarized;
        chat.code = u.code;
    }
    send(ChatEvent::Chat { id: chat.id.clone(), title: chat.title.clone() });
    // (None sent: nothing to note.)
    if let Some(b) = &req.browser {
        note_browser(&chat.id, &Value::Object(b.clone()));
    }
    Ok((chat, mark_news(req)))
}
