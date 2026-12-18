// mail_search: finds mail and shows it in Mail's list, the search in Mail's search field.
use super::query::{FOUND, Found, PLACES, item_of, line, list_for, mail_query};
use super::util::{NO_PAGE, accounts, plural, refused, when};
use super::{Help, saying};
use crate::apps::{LiveTool, ToolDone, tool};
use crate::base::*;
use crate::mail_desk::desk_command;
use crate::shared::mail_desk::DeskOrder;
use crate::shared::protocol::{Action, ActionDo, Card, Row, ToolResult};

/// mail_search: finds mail and shows it in Mail.
pub fn search_tool(help: Help) -> LiveTool {
    let t = tool(
        "mail_search",
        "Looking through your mail",
        false,
        "Finds emails in the user's Gmail and SHOWS them in Mail: its list filtered to them, with the search in Mail's search field so the user sees what was looked for and can change it. Fill in what the user described: a sender (from: a name, a word of the address, or a company), words in it, a year or a period, an attachment, unread. From a description (\"the hotel confirmation for December\"), use two to four telling words, never the whole description (Gmail needs every word to be there); the email may be in German or English, so give both with OR ((rechnung OR invoice)). If it finds nothing or too much, search again, wider or narrower, before answering. Answers with a short numbered list (newest first, at most 10, and how many more): refer to them by that number (\"the second one\") with mail_open. Say in a sentence how many there are and what the newest is; don't read the list out.",
        json!({
            "type": "object",
            "properties": {
                "from": { "type": "string", "description": "The sender: a name, a company, or part of the address (\"steam\", \"anna\")." },
                "to": { "type": "string", "description": "Who it was sent to (for mail the user sent)." },
                "words": { "type": "string", "description": "Words that are in it, plainly (\"warframe\"); several words must all be there. (a OR b) for either." },
                "subject": { "type": "string", "description": "Words in the subject." },
                "year": { "type": "integer", "description": "Only that year (\"from this year\": the current year)." },
                "after": { "type": "string", "description": "From this day on, YYYY-MM-DD." },
                "before": { "type": "string", "description": "Before this day, YYYY-MM-DD." },
                "newer_than": { "type": "string", "description": "No older than: 7d, 3m, 1y." },
                "has_attachment": { "type": "boolean", "description": "Only emails with files attached." },
                "unread": { "type": "boolean", "description": "Only unread ones." },
                "starred": { "type": "boolean", "description": "Only starred ones." },
                "place": { "type": "string", "enum": PLACES, "description": "Where to look (leave out for everything but spam and the bin)." },
                "query": { "type": "string", "description": "Anything else, in Gmail's own search words (filename:pdf, -from:x, label:receipts)." },
                "account": { "type": "string", "description": "Which account (part of its address). Leave out for all." },
            },
        }),
        move |args, ctx| async move {
            let q = mail_query(&args);
            if q.is_empty() {
                return Err(refused("Say what to look for: a sender, words, a period (or all of them)."));
            }
            let front = help.own(&ctx).by_person;
            (ctx.status)(&format!("Looking for {q}…"));
            let from = accounts(args.get("account"))?;
            let (threads, more) = list_for(&q, &from).await?;
            let items: Vec<_> = threads.iter().map(|t| (item_of(t), t.snippet.clone())).collect();
            FOUND.set(Found { query: q.clone(), items: items.clone() });
            let ack = desk_command(DeskOrder::Search { q: q.clone() }, front, None).await;
            let top = &items[..items.len().min(10)];
            let rest = threads.len() - top.len();
            let place = if ack.is_some() {
                format!("Shown in Mail, with \"{q}\" in its search field")
            } else {
                format!("{NO_PAGE} The search was \"{q}\"")
            };
            if threads.is_empty() {
                let text =
                    format!("{place}: nothing matches. Try fewer or other words (the sender alone, a wider period).");
                return Ok(ToolResult { text, card: None, open: help.shown(front) }.into());
            }
            let rows = top
                .iter()
                .map(|(t, snippet)| Row {
                    avatar: Some(t.from.clone()),
                    title: t.from.clone(),
                    quiet: (t.unread != Some(true)).then_some(true),
                    right: Some(when(&t.date)),
                    sub: Some(t.subject.clone()),
                    lines: Some(if snippet.is_empty() { vec![] } else { vec![snippet.clone()] }),
                    actions: Some(vec![Action {
                        label: "Open".into(),
                        primary: None,
                        act: ActionDo::Open { target: Some(json!({ "account": t.account, "id": t.id })) },
                    }]),
                    ..Default::default()
                })
                .collect();
            let card = Card {
                kicker: Some("Search".into()),
                title: plural(threads.len(), "conversation") + if more { " or more" } else { "" },
                text: Some(format!("for {q}")),
                rows: Some(rows),
                rows_shown: Some(5),
                ..Default::default()
            };
            let list: Vec<String> = top.iter().enumerate().map(|(i, (t, s))| line(t, s, i)).collect();
            let text = format!(
                "{place}: {}{}, newest first. The user sees the list; say how many and what the newest is, don't read them all out. Refer to one by its number with mail_open.\n{}{}",
                plural(threads.len(), "conversation"),
                if more { " (and more further back)" } else { "" },
                list.join("\n"),
                if rest > 0 { format!("\n…and {rest} more.") } else { String::new() }
            );
            Ok(ToolDone::from(ToolResult { text, card: Some(card), open: help.shown(front) }))
        },
    );
    saying(t, "Looking through your mail.")
}
