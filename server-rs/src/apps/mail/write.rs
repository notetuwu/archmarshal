// mail_write: Mail's compose window opened for a new email, a reply or a forward, filled with what the model gives.
use super::pick::pick;
use super::util::{NO_PAGE, SEEN, compose_now, compose_text, refused, text, writable};
use super::{Help, saying};
use crate::apps::{LiveTool, RunContext, ToolDone, tool};
use crate::base::*;
use crate::google::thread_of;
use crate::mail_desk::{desk_command, desk_pages};
use crate::shared::mail_desk::{DeskOrder, Thread};
use crate::shared::protocol::{Action, ActionDo, Card, ToolResult};

/// mail_write: the compose window opened and filled in.
pub fn write_tool(help: Help) -> LiveTool {
    let t = tool(
        "mail_write",
        "Opening a new email",
        false,
        "Opens Mail's compose window for a new email, a reply or a forward, filled with what you give (all optional: the user may want to say what goes in bit by bit). The user sees it and can type into it too; it is NOT sent. Then change it with mail_fill as they tell you, read it back with mail_read_draft, and send it only with mail_send. Write as the user, in the language of the email being answered or of their request; never invent facts; put what only they know in [square brackets]. If they didn't say what to write, ask them what it should say.",
        json!({
            "type": "object",
            "properties": {
                "kind": { "type": "string", "enum": ["new", "reply", "reply_all", "forward"], "description": "A new email (default), or a reply to / forward of an email." },
                "which": { "type": "string", "description": "For a reply or forward: the email's number in the list, or an id. Leave out for the one open or picked." },
                "to": { "type": "string", "description": "Addresses, separated by commas (\"Anna <anna@example.org>\"). For a reply: leave out." },
                "cc": { "type": "string", "description": "Copied to." },
                "subject": { "type": "string", "description": "The subject. For a reply or forward: leave out." },
                "body": { "type": "string", "description": "The text, plain (no Markdown), with greeting and closing. Leave out to start empty." },
                "account": { "type": "string", "description": "The account to send from (part of its address), for a new email with several accounts." },
            },
        }),
        move |args, ctx| async move { write(help, args, ctx).await },
    );
    saying(t, "Opening a new email.")
}

async fn write(help: Help, args: Map<String, Value>, ctx: RunContext) -> Res<ToolDone> {
    let front = help.own(&ctx).by_person;
    let how = Some(text(args.get("kind"), 20)).filter(|s| !s.is_empty()).unwrap_or_else(|| "new".into());
    let senders = writable();
    if senders.is_empty() {
        return Err(refused(
            "The connected accounts can only be read: the user connects one again in Settings → Accounts to write mail.",
        ));
    }
    // (An email already being written stays: what the person typed there is never thrown away.)
    let now = if desk_pages() > 0 { compose_now(false).await } else { None };
    if let Some(now) =
        now.filter(|n| !js::trim(&n.to).is_empty() || !js::trim(&n.subject).is_empty() || !js::trim(&n.body).is_empty())
    {
        let to = if now.to.is_empty() { "nobody yet" } else { &now.to };
        return Err(refused(format!(
            "An email is being written already (to {to}, subject \"{}\"). Change it with mail_fill, or the user sends or closes it first.",
            now.subject
        )));
    }
    let wanted = text(args.get("account"), 300).to_lowercase();
    let mut draft = Map::new();
    draft.insert("account".into(), json!(senders.iter().find(|e| e.contains(&wanted)).unwrap_or(&senders[0])));
    draft.insert("to".into(), json!(text(args.get("to"), 1000)));
    draft.insert("cc".into(), json!(text(args.get("cc"), 1000)));
    draft.insert("subject".into(), json!(text(args.get("subject"), 300)));
    draft.insert("text".into(), json!(text(args.get("body"), 20_000)));
    let mut opened = None;
    if how != "new" {
        let p = pick(args.get("which"), args.get("account"), &ctx).await?;
        let t = thread_of(&p.account, &p.id, false).await?;
        let m = t.messages.iter().rev().find(|x| !x.draft).or(t.messages.last()).cloned().unwrap_or_default();
        if !senders.contains(&t.account) {
            return Err(refused(format!(
                "{} can only be read: the user connects it again in Settings → Accounts to answer from it.",
                t.account
            )));
        }
        let me = t.account.to_lowercase();
        let addr = |s: &str| {
            let a = re!(r"<([^>]+)>").captures(s).map(|c| c[1].to_string()).unwrap_or_else(|| s.to_string());
            js::trim(&a).to_lowercase()
        };
        let back = if m.mine {
            m.to.clone()
        } else if !m.reply_to.is_empty() {
            m.reply_to.clone()
        } else {
            m.from.clone()
        };
        let mark = |subject: &str, w: &str| {
            let already = subject.get(..w.len()).is_some_and(|h| h.eq_ignore_ascii_case(w))
                && subject[w.len()..].starts_with(':');
            if already { subject.to_string() } else { format!("{w}: {subject}") }
        };
        draft.insert("account".into(), json!(t.account));
        draft.insert("thread".into(), json!(t.id));
        if how == "forward" {
            draft.insert("subject".into(), json!(mark(&m.subject, "Fwd")));
            draft.insert("forward".into(), json!(m.id));
            if !m.files.is_empty() {
                draft.insert("carry".into(), json!({ "id": m.id, "files": m.files }));
            }
        } else {
            let others: Vec<String> = if how == "reply_all" {
                let to: Vec<&str> = if m.mine { vec![] } else { m.to.split(',').collect() };
                to.into_iter()
                    .chain(m.cc.split(','))
                    .map(|s| js::trim(s).to_string())
                    .filter(|s| !s.is_empty() && addr(s) != me && addr(s) != addr(&back))
                    .collect()
            } else {
                vec![]
            };
            let cc: Vec<String> =
                [others.join(", "), text(args.get("cc"), 1000)].into_iter().filter(|s| !s.is_empty()).collect();
            draft.insert("to".into(), json!(back));
            draft.insert("cc".into(), json!(cc.join(", ")));
            draft.insert("subject".into(), json!(mark(&m.subject, "Re")));
            draft.insert("reply".into(), json!(m.id));
            draft.insert("quote".into(), json!(true));
        }
        opened = Some(Thread { account: t.account.clone(), thread: t.id.clone() });
    }
    let ack = desk_command(DeskOrder::Compose { draft: draft.clone(), open: opened }, front, Some(6000)).await;
    let label = if how == "forward" {
        "forward"
    } else if how.starts_with("reply") {
        "reply"
    } else {
        "new email"
    };
    let Some(compose) = ack.and_then(|a| a.compose.flatten()) else {
        // (No window to show it in: a card whose button opens it in Mail, as before.)
        let field = |k: &str| draft.get(k).map(js::text).unwrap_or_default();
        let to = field("to");
        let first = re!(r#"<[^>]*>|""#).replace_all(to.split(',').next().unwrap_or(""), "");
        let first = js::trim(&first);
        let card = Card {
            kicker: Some(if how == "new" { "Draft".into() } else { format!("Draft {label}") }),
            avatar: Some(if first.is_empty() { "?".into() } else { first.to_string() }),
            title: Some(field("subject")).filter(|s| !s.is_empty()).unwrap_or_else(|| "(no subject)".into()),
            text: Some(format!("to {} · from {}", if to.is_empty() { "nobody yet" } else { &to }, field("account"))),
            body: Some(field("text")),
            note: Some("Not sent. Open it to change and send it.".into()),
            actions: Some(vec![Action {
                label: "Open the draft".into(),
                primary: Some(true),
                act: ActionDo::Open { target: Some(json!({ "compose": draft })) },
            }]),
            ..Default::default()
        };
        let text = format!(
            "{NO_PAGE} The draft is shown as a card with a button that opens it in Mail. It has NOT been sent; say so in a few words."
        );
        return Ok(ToolDone::from(ToolResult { text, card: Some(card), open: None }));
    };
    SEEN.with_borrow_mut(|s| s.insert(ctx.context.chat.clone(), compose.clone()));
    let text = format!(
        "The compose window for a {label} is open in Mail, not sent. The user can type into it too. It holds now:\n{}\n\nChange it with mail_fill as they tell you; send only with mail_send.",
        compose_text(&compose)
    );
    Ok(ToolDone::from(ToolResult { text, card: None, open: help.shown(front) }))
}
