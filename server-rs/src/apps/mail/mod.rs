// Mail in the chat: the Gmail accounts connected in Settings → Accounts (google), driven the way the person would
// drive the Mail page, by voice or in a typed chat. The tools find mail and show it in Mail (the list filtered, the
// search in Mail's search field), open one email in the reading view, go back to the list, open the compose window and
// fill it in while the person watches (and types into it themselves), read the draft back, and send it or archive and
// delete, which is always asked first (a mark as read or a star on a few is done at once): in a chat with the asking
// card (Deny, Allow), in conversation mode aloud, confirmed only by the person's next message (own's ask_first and
// change_confirm).
//
// The page is told through Mail's desk (mail_desk): it does what it's told and says what it shows. Before a tool
// changes the email being written it reads the window as it is, and a field the person changed since is left as they
// wrote it. With no window open, a search still answers, and an email to write becomes a card that opens it.
//
// Mail is private in a way a trip isn't: the tools are only offered to models that run on this computer, unless
// Settings says models over the internet may read it too.
//
// The parts: app.rs (the app and what the model is told), one file per group of tools (search, read, write, fill,
// send, organize), query.rs and pick.rs (the search and the email meant), util.rs (what they share), ask.rs (asking
// first).
mod app;
mod ask;
mod fill;
mod organize;
mod pick;
mod query;
mod read;
mod search;
mod send;
#[cfg(test)]
mod tests;
mod util;
mod write;

pub use app::mail_app;
pub use query::mail_query;

use super::{LiveTool, RunContext};
use crate::base::*;
use crate::own::{Kind, OwnContext};

/// What a tool gets from the app: the turn's own context, and whether to bring Mail to the front.
#[derive(Clone, Copy)]
pub struct Help {
    pub kind: Kind,
}
impl Help {
    /// The turn is the person's own message: Mail comes to the front for what a tool shows.
    pub fn own(&self, rc: &RunContext) -> OwnContext {
        OwnContext {
            chat_id: rc.context.chat.clone(),
            kind: self.kind,
            allow: None,
            by_person: crate::runs::turn_by_person(&rc.context.chat),
            model: None,
            signal: Some(rc.signal.clone()),
        }
    }
    pub fn shown(&self, front: bool) -> Option<Value> {
        front.then(|| json!({ "desk": true }))
    }
}
/// A tool with what conversation mode says before it.
pub fn saying(mut t: LiveTool, said: &'static str) -> LiveTool {
    t.saying = Some(Rc::new(move |_: &Map<String, Value>| said.to_string()));
    t
}
