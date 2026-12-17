// Mail as an app of the chat: its tools, what the model is told about them and what Mail shows now, and to which
// models it is offered.
use super::Help;
use super::fill::{fill_tool, read_draft_tool};
use super::organize::organize_tool;
use super::read::{back_tool, open_tool, read_tool};
use super::search::search_tool;
use super::send::send_tool;
use super::util::{live, when};
use super::write::write_tool;
use crate::apps::{LiveApp, built_in};
use crate::base::*;
use crate::mail_desk::{desk_pages, desk_state};
use crate::own::Kind;
use crate::shared::network::ModelPlace;
use crate::shared::types::Provider;
use crate::store::read_settings;

const TALK: &str = "Mail (the user's Gmail): you drive it yourself, directly, never through a task. Mail is on the user's screen. mail_search finds mail and shows it in Mail; mail_open opens one by its number (\"the second one\"), next or previous; mail_back goes back to the list; mail_read reads one to answer from it. To write: mail_write opens the compose window (ask what it should say if they didn't tell you), mail_fill changes it as they speak (to, subject, the text, a paragraph more, a shorter version), mail_read_draft reads it back. mail_organize marks as read or unread and stars a few at once. mail_send, and mail_organize when it archives, bins, moves or takes many, are never done at once: they answer with the question; ask it aloud (who it goes to and the subject), and only after the user said yes in their own next message call change_confirm.";
const CHAT: &str = "Mail (the user's Gmail): mail_search finds mail and shows it in Mail (its list and search field), mail_open opens one there by its number in the list, mail_back goes back to the list, mail_read reads one to answer from it. To write: mail_write opens Mail's compose window (a new email, a reply, a forward), mail_fill changes it as the user tells you, mail_read_draft reads it back. mail_send sends what the window shows and always asks the user first; mail_organize marks as read or unread and stars a few at once, and asks first before it archives, bins, moves or takes more than five.";

pub fn mail_app(kind: Kind) -> LiveApp {
    let on = !live().is_empty();
    let help = Help { kind };
    let guide = if kind == Kind::Talk { TALK } else { CHAT };
    // (What Mail shows right now, when a window has it: what "that one" and "the second one" mean. Earlier answers
    // about Mail may be out of date: the person also uses it by hand.)
    let desk = desk_state();
    let on_screen = if desk_pages() > 0 && desk.at != 0 {
        let list = if desk.items.is_empty() {
            String::new()
        } else {
            let items: Vec<String> = desk
                .items
                .iter()
                .take(10)
                .enumerate()
                .map(|(i, t)| format!("{}. {}, \"{}\", {}", i + 1, t.from, t.subject, when(&t.date)))
                .collect();
            format!(" The list: {}.", items.join("; "))
        };
        format!(
            " Mail shows right now: {}{list} What you said or were told about Mail earlier may be out of date: use the tools for what's in it now.",
            desk.view.text
        )
    } else {
        String::new()
    };
    let tools = vec![
        search_tool(help),
        open_tool(help),
        read_tool(),
        back_tool(help),
        write_tool(help),
        fill_tool(help),
        read_draft_tool(),
        send_tool(help),
        organize_tool(help),
    ];
    let mut app = built_in(
        "mail",
        "Mail",
        "Your connected Gmail accounts: the chat finds mail and shows it in Mail, opens it, and writes emails in Mail's compose window as you tell it; sending is asked first, every time.",
        "mail",
        tools,
    );
    app.guide = format!("{guide}{on_screen}");
    app.enabled = on;
    app.running = on;
    if !on {
        app.problem = "no Gmail account connected (Settings → Accounts)".into();
    }
    // Only for models on this computer or another computer of the person's (their mail goes to that computer then),
    // unless the person allowed the ones online (Settings → Accounts).
    app.offered_to = Some(Rc::new(|p: &Provider| p.place != ModelPlace::Online || read_settings().mail.cloud));
    app
}
