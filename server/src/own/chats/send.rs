// Sending a chat a message (chat_send) and stopping one (chat_stop).
use super::helpers::*;
use super::limits::{answer_of, hops_of, turn_of, waits_for};
use super::pick::{me, named, pick_chat, turn_for};
use crate::base::*;
use crate::own::tools::*;
use crate::own::{Kind, OwnContext};
use crate::refuse;
use crate::shared::code::CodeAllow;
use crate::shared::runs::FromChat;
use crate::store::chat_info;

pub fn send() -> OwnTool {
    OwnTool {
        name: "chat_send",
        label: ["Send a chat a message", "Sending a chat a message", "Sent a chat a message"],
        about: Some(|a| text(a.get("chat"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Sends another chat a message, marked as coming from this chat: it starts a turn there (one that's working gets it after its current turn; a chat this chat started itself reads it at its next step). A chat of this project (in a code chat) or one this chat started itself gets it without asking the user; any other only after the user said yes.".into(),
        parameters: json!({
            "type": "object",
            "properties": {
                "chat": str("The chat's id (from chats_list) or its title."),
                "message": str("What to tell it. It doesn't see this conversation: say everything it needs."),
                "wait": {
                    "type": "boolean",
                    "description": "true: this call returns only once that chat has finished, with its answer (this can take minutes). false (default): at once; chat_read shows its answer later.",
                },
            },
            "required": ["chat", "message"],
        }),
        run: run(send_run),
    }
}

async fn send_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let me = me(&ctx);
    let message = said(a.get("message"), 100_000);
    let wait = yes(a.get("wait"));
    let Some(me) = me else { refuse!("This chat isn't there any more.") };
    let c = pick_chat(Some(&me), a.get("chat"))?;
    if c.id == me.id {
        refuse!("That's this chat: a chat can't message itself.");
    }
    if message.is_empty() {
        refuse!("The message is empty.");
    }
    if turn_of(&ctx.chat_id, |t| t.sends) >= MAX_SENDS {
        refuse!("That's more than {MAX_SENDS} messages in one turn: stop here and tell the user where things stand.");
    }
    if hops_of(&me) >= MAX_HOPS {
        refuse!(
            "The chats have been messaging each other for a while without the user: stop here and tell the user where things stand, so they can say how to go on."
        );
    }
    // (It waits for this one, directly or through others: waiting for it would never end.)
    if wait {
        let mut x = Some(c.id.clone());
        let mut n = 0;
        while let Some(id) = x.filter(|_| n < 20) {
            let next = waits_for(&id);
            if next.as_deref() == Some(me.id.as_str()) {
                refuse!("\"{}\" is itself waiting for this chat's answer: send without wait, or just answer.", c.title);
            }
            x = next;
            n += 1;
        }
    }
    let mine = c.started_by.as_deref() == Some(me.id.as_str());
    let ours = ctx.kind == Kind::Code
        && me.project.as_deref().is_some_and(|p| !p.is_empty())
        && c.project.as_deref() == me.project.as_deref();
    let busy = matches!(state_of(&c.id).0.as_str(), "working" | "waiting");
    let ask = format!(
        "Send {} this message{}{}: \"{}\"?",
        named(&c),
        if busy { " (it's working: it gets it after its current turn)" } else { "" },
        if c.code.as_ref().is_some_and(|x| x.allow == CodeAllow::All) {
            " (it works in Bypass: it does what it's asked without asking you)"
        } else {
            ""
        },
        quote(&message, 160)
    );
    let go = async move {
        if turn_of(&ctx.chat_id, |t| {
            let full = t.sends >= MAX_SENDS;
            if !full {
                t.sends += 1;
            }
            full
        }) {
            refuse!("That's more than {MAX_SENDS} messages in one turn.");
        }
        let from = FromChat {
            chat_id: me.id.clone(),
            title: chat_info(&me.id).map(|x| x.title.clone()).unwrap_or_else(|| me.title.clone()),
        };
        // (Its own worker or task, at work: it reads it at its next step, as a conductor's word to its task always
        // did.)
        if mine
            && !wait
            && crate::runs::queue_run(&c.id, &format!("Message from {} (chat {}): {message}", from.title, from.chat_id))
        {
            return Ok(OwnResult::text(format!("Told \"{}\": it reads it at its next step.", c.title)));
        }
        let mut req = turn_for(&c, &model_of(&me));
        req.text = message;
        req.from = Some(from);
        crate::runs::start_run(req, vec![]).await?;
        if !wait {
            return Ok(OwnResult::text(format!(
                "Sent to \"{}\". It works on it by itself{}; chat_read shows its answer later.",
                c.title,
                if busy { " once its current turn is through" } else { "" }
            )));
        }
        let answer = answer_of(&me.id, &c.id, ctx.signal.as_ref()).await?;
        Ok(OwnResult::text(format!("\"{}\" answered:\n\n{answer}", c.title)))
    };
    if mine || ours {
        return Ok(Answer::Done(go.await?));
    }
    Ok(Proposal::new(ask, go).into())
}

pub fn stop() -> OwnTool {
    OwnTool {
        name: "chat_stop",
        label: ["Stop a chat", "Stopping a chat", "Stopped a chat"],
        about: Some(|a| text(a.get("chat"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesArchmarshal,
        description: "Stops a chat that is working (what the user had queued for it stays). One this chat started itself is stopped at once; any other only after the user said yes.".into(),
        parameters: json!({
            "type": "object",
            "properties": { "chat": str("The chat's id (from chats_list) or its title.") },
            "required": ["chat"],
        }),
        run: run(|a, ctx| async move {
            let c = pick_chat(me(&ctx).as_ref(), a.get("chat"))?;
            let (state, doing) = state_of(&c.id);
            if c.id == ctx.chat_id {
                refuse!("That's this chat: to stop, just end your turn.");
            }
            if state != "working" && state != "waiting" {
                return done(format!("\"{}\" isn't working, so there's nothing to stop.", c.title));
            }
            let mine = c.started_by.as_deref() == Some(ctx.chat_id.as_str());
            let ask = format!(
                "Stop {}, which is {} now{}?",
                named(&c),
                if state == "waiting" { "waiting for you" } else { "working" },
                if doing.is_empty() { String::new() } else { format!(" ({})", quote(&doing, 80)) }
            );
            let title = c.title;
            let go = async move {
                Ok(OwnResult::text(if crate::runs::stop_run(&c.id) {
                    format!("Stopped \"{title}\".")
                } else {
                    format!("\"{title}\" wasn't working any more.")
                }))
            };
            if mine {
                return Ok(Answer::Done(go.await?));
            }
            Ok(Proposal::new(ask, go).into())
        }),
    }
}
