// What the island's buttons do, and what it hears of the conversation. A press comes from the windows' own thread and
// is carried out on the server's (its pages and runs live there): stop ends the turn, mute and end are the page's to do
// for the conversation it holds (they reach it with the activity events, as Mail's desk does). The page tells the
// conversation's state back (POST /api/overlay/talk).
use super::scene::{Talk, change, scene};
use crate::base::*;
use std::sync::OnceLock;
use tokio::sync::mpsc::{UnboundedSender, unbounded_channel};

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Press {
    Mute,
    Stop,
    End,
}

static TO_SERVER: OnceLock<UnboundedSender<Press>> = OnceLock::new();

/// Starts carrying presses out, on the server's thread (once).
pub fn listen() {
    // (Only on the server's own thread, where its tasks run: a test that shows the overlay has none.)
    if TO_SERVER.get().is_some() || tokio::runtime::Handle::try_current().is_err() {
        return;
    }
    let (tx, mut rx) = unbounded_channel();
    if TO_SERVER.set(tx).is_err() {
        return;
    }
    go(async move {
        while let Some(p) = rx.recv().await {
            carry_out(p);
        }
    });
}

/// From the windows' thread.
pub fn press(p: Press) {
    if let Some(tx) = TO_SERVER.get() {
        let _ = tx.send(p);
    }
}

fn carry_out(p: Press) {
    let (chat, talking) = {
        let s = scene();
        (s.chat.clone(), s.talk.is_some())
    };
    let tell = |act: &str| crate::activity::to_pages(&json!({ "type": "overlay-act", "act": act }));
    match p {
        Press::Mute => {
            tell("mute");
        }
        Press::Stop => {
            if let Some(c) = &chat {
                crate::runs::stop_run(c);
            }
            if talking {
                tell("stop");
            }
            // (Said to be over at once, also when nothing ran any more.)
            if let Some(c) = &chat {
                super::finish(c);
            }
        }
        Press::End => {
            if let Some(c) = &chat {
                crate::runs::stop_run(c);
            }
            if talking {
                tell("end");
            }
            change(|s| s.hidden = true);
        }
    }
}

/// POST /api/overlay/talk: the conversation the page holds, or { off: true } when it ended.
pub fn talk_said(v: &Value) {
    let text = |k: &str| v.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let flag = |k: &str| v.get(k).and_then(Value::as_bool).unwrap_or(false);
    let talk = (!flag("off")).then(|| Talk {
        chat: text("chatId"),
        kind: text("kind"),
        words: text("words"),
        muted: flag("muted"),
        always: flag("always"),
        replying: flag("replying"),
    });
    if scene().talk == talk {
        return;
    }
    let chat = talk.as_ref().map(|t| t.chat.clone()).filter(|c| !c.is_empty());
    change(|s| {
        // (Shown again when a conversation starts, not when one ends: its X ends it, and is to stay pressed.)
        if s.talk.is_none() && talk.is_some() {
            s.hidden = false;
        }
        s.talk = talk;
    });
    // (A conversation starting shows the island at once, before its first turn.)
    if let Some(c) = chat.filter(|c| scene().chat.as_deref() != Some(c)) {
        super::join(&c);
    }
}
