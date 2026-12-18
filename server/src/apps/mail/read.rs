// Reading mail: one conversation opened in Mail (mail_open), read without showing it (mail_read), back to the list
// (mail_back).
use super::pick::pick;
use super::util::{NO_PAGE, conversation, when};
use super::{Help, saying};
use crate::apps::{LiveTool, ToolDone, tool};
use crate::base::*;
use crate::mail_desk::{desk_command, desk_state};
use crate::shared::mail_desk::DeskOrder;
use crate::shared::protocol::{Action, ActionDo, Card, Chip, ToolResult};

fn which_params(which: &str) -> Value {
    json!({
        "type": "object",
        "properties": {
            "which": { "type": "string", "description": which },
            "account": { "type": "string", "description": "The account, for an id from another account." },
        },
    })
}

/// mail_open: one conversation in Mail's reading view.
pub fn open_tool(help: Help) -> LiveTool {
    let t = tool(
        "mail_open",
        "Opening an email",
        false,
        "Opens one conversation in Mail's reading view, where the user reads it, and gives you its text. `which` is its number in the list shown (\"2\" for the second one), \"next\" or \"previous\" (from the one open), or an id. Leave it out for the one the user picked to ask about, or the one open. Say who it's from and what it's about in a sentence or two; read it out only if asked.",
        which_params("Its number in the list (\"2\"), \"next\", \"previous\", \"first\", \"last\", or an id."),
        move |args, ctx| async move {
            let front = help.own(&ctx).by_person;
            let p = pick(args.get("which"), args.get("account"), &ctx).await?;
            let c = conversation(&p.account, &p.id, 3000).await?;
            let ack =
                desk_command(DeskOrder::Open { account: p.account.clone(), thread: p.id.clone() }, front, None).await;
            let lead = if ack.is_some() { "Open in Mail".to_string() } else { format!("{NO_PAGE} Read") };
            let place = if p.at > 0 { format!(" ({} of {})", p.at, p.of) } else { String::new() };
            let text = format!("{lead}{place}: {}.\n{}", c.head, c.body);
            Ok(ToolDone::from(ToolResult { text, card: None, open: help.shown(front) }))
        },
    );
    saying(t, "Opening it.")
}

/// mail_read: one email read in full, shown as a card.
pub fn read_tool() -> LiveTool {
    let t = tool(
        "mail_read",
        "Reading an email",
        false,
        "Reads one email in full without showing it anywhere (its text and the names of its attachments), to answer from it: a booking's dates, an invoice's amount, a confirmation number. `which` as for mail_open; leave it out for the one the user picked or the one open. Shown to the user as a card.",
        which_params("Its number in the list (\"2\"), or an id."),
        |args, ctx| async move {
            let p = pick(args.get("which"), args.get("account"), &ctx).await?;
            let c = conversation(&p.account, &p.id, 12_000).await?;
            let m = &c.m;
            let address = if m.address != m.name { m.address.clone() } else { String::new() };
            let line: Vec<String> =
                [m.name.clone(), address, when(&m.date)].into_iter().filter(|s| !s.is_empty()).collect();
            let card = Card {
                kicker: Some(c.t.account.clone()),
                avatar: Some(m.name.clone()),
                title: c.t.subject.clone(),
                text: Some(line.join(" · ")),
                chips: Some(m.attachments.iter().map(|x| Chip { text: x.clone(), tone: None }).collect()),
                body: Some(js::cut(&m.text, 6000).to_string()),
                actions: Some(vec![Action {
                    label: "Open in Mail".into(),
                    primary: None,
                    act: ActionDo::Open { target: Some(json!({ "account": c.t.account, "id": m.id })) },
                }]),
                ..Default::default()
            };
            let text = format!(
                "The email (shown to the user as a card; answer from it, don't paste it): {}.\n{}",
                c.head, c.body
            );
            Ok(ToolDone::from(ToolResult { text, card: Some(card), open: None }))
        },
    );
    saying(t, "Reading it.")
}

/// mail_back: back to the list.
pub fn back_tool(help: Help) -> LiveTool {
    let t = tool(
        "mail_back",
        "Back to the list",
        false,
        "Closes the email being read in Mail, back to the list (the search stays).",
        json!({ "type": "object", "properties": {} }),
        move |_args, ctx| async move {
            let front = help.own(&ctx).by_person;
            let ack = desk_command(DeskOrder::List, front, None).await;
            let s = desk_state();
            let text = if ack.is_some() {
                let still = if s.query.is_empty() {
                    format!(" ({})", s.place)
                } else {
                    format!(", still searching \"{}\"", s.query)
                };
                format!("Back at the list in Mail{still}.")
            } else {
                NO_PAGE.to_string()
            };
            Ok(ToolDone::from(ToolResult { text, card: None, open: help.shown(front) }))
        },
    );
    saying(t, "Back to the list.")
}
