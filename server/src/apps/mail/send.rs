// mail_send: the email being written sent, exactly as the window shows it, only on the person's yes.
use super::ask::{Asked, as_run};
use super::util::{NO_PAGE, NOT_OPEN, compose_now, plural, refused, words};
use super::{Help, saying};
use crate::apps::{AskPerson, LiveTool, ToolDone, tool};
use crate::base::*;
use crate::mail_desk::{desk_command, desk_pages};
use crate::own::ask_first;
use crate::shared::mail_desk::DeskOrder;
use crate::shared::protocol::ToolResult;

/// Sending: what the window shows, and only once the person said yes to who it goes to and what it's about.
async fn send_it() -> Res<Asked> {
    let Some(now) = compose_now(false).await else {
        return Err(refused(if desk_pages() > 0 { NOT_OPEN.to_string() } else { format!("{NO_PAGE} {NOT_OPEN}") }));
    };
    if js::trim(&now.to).is_empty() && js::trim(&now.cc).is_empty() && js::trim(&now.bcc).is_empty() {
        return Err(refused("It has no address yet: ask the user who it's for and set `to` with mail_fill."));
    }
    let gaps = re!(r"\[[^\]\n]{2,60}\]").is_match(&now.body);
    let who = [&now.to, &now.cc, &now.bcc].into_iter().find(|s| !s.is_empty()).cloned().unwrap_or_default();
    let cc = if !now.cc.is_empty() && !now.to.is_empty() { format!(", cc {}", now.cc) } else { String::new() };
    let files =
        if now.files.is_empty() { String::new() } else { format!(", {} attached", plural(now.files.len(), "file")) };
    let ask = format!(
        "Send the email to {who}{cc} with the subject \"{}\" ({}{files}){}?",
        if now.subject.is_empty() { "(none)" } else { &now.subject },
        plural(words(&now.body), "word"),
        if gaps { ", though its text still has [something in brackets] to fill in" } else { "" }
    );
    let go = Box::pin(async move {
        let ack = desk_command(DeskOrder::Send { expect: now }, false, Some(90_000)).await;
        Ok(match ack {
            None => "The compose window didn't answer, so it may not have been sent. Tell the user to look at Mail and press Send there if it's still open.".to_string(),
            Some(a) if !a.ok => format!(
                "Not sent: {}. Tell the user in a sentence.",
                a.error.unwrap_or_else(|| "the window didn't send it".into())
            ),
            Some(_) => format!("Sent to {who}."),
        })
    });
    Ok(Asked::Ask { ask, go })
}

/// mail_send: the email sent, once the person said yes.
pub fn send_tool(help: Help) -> LiveTool {
    let t = tool(
        "mail_send",
        "Sending the email",
        false,
        "Sends the email being written in Mail's compose window, exactly as the window shows it. The user is always asked first (who it goes to, the subject); it's only sent on their yes. Only when the user asked to send it.",
        json!({ "type": "object", "properties": {} }),
        move |args, ctx| async move {
            // (In a chat the question is its card's: the compose window says so meanwhile, with the way to it.)
            let ask: Option<AskPerson> = ctx.ask.clone().map(|ask| {
                let chat = ctx.context.chat.clone();
                Rc::new(move |q: String| {
                    let (ask, chat) = (ask.clone(), chat.clone());
                    Box::pin(async move {
                        let asking = |text: String, chat: String| {
                            go(async move { desk_command(DeskOrder::Asking { text, chat }, false, None).await });
                        };
                        asking(q.clone(), chat.clone());
                        let said = ask(q).await;
                        asking(String::new(), chat);
                        said
                    }) as Soon<Res<bool>>
                }) as AskPerson
            });
            let run = as_run(|| Box::pin(send_it()));
            let text = ask_first("mail_send", args, help.own(&ctx), run, ask).await?.text;
            Ok(ToolDone::from(ToolResult { text, ..Default::default() }))
        },
    );
    saying(t, "Let me check it before it goes.")
}
