// mail_organize: conversations archived, binned, moved, marked as read or unread, starred.
use super::ask::{Asked, as_run};
use super::query::shown_list;
use super::util::{plural, refused, text, writable};
use super::{Help, saying};
use crate::apps::{LiveTool, ToolDone, tool};
use crate::base::*;
use crate::google::move_thread;
use crate::mail_desk::{desk_command, desk_state};
use crate::own::ask_first;
use crate::shared::mail_desk::{DeskItem, DeskOrder};
use crate::shared::protocol::ToolResult;

const ACTIONS: [(&str, &str, &str); 7] = [
    ("archive", "Archive", "Archived"),
    ("trash", "Move to the bin", "Moved to the bin"),
    ("read", "Mark as read", "Marked as read"),
    ("unread", "Mark as unread", "Marked as unread"),
    ("star", "Star", "Starred"),
    ("unstar", "Take the star off", "Took the star off"),
    ("inbox", "Move to the inbox", "Moved to the inbox"),
];
const LIGHT: [&str; 4] = ["read", "unread", "star", "unstar"];

/// mail_organize: archive, bin, mark, star.
pub fn organize_tool(help: Help) -> LiveTool {
    let names: Vec<&str> = ACTIONS.iter().map(|a| a.0).collect();
    let t = tool(
        "mail_organize",
        "Organising mail",
        false,
        "Archives, moves to the bin, marks as read or unread, stars or unstars conversations: the one open, or some of the list shown by their numbers. Marking as read or unread and starring up to five is done at once (it's put back the same way); archiving, the bin, moving to the inbox and anything on more than five ask the user first. Only when the user asked for it.",
        json!({
            "type": "object",
            "properties": {
                "action": { "type": "string", "enum": names, "description": "What to do." },
                "which": { "type": "string", "description": "\"open\" (default), numbers from the list (\"1, 3\"), or \"all\" for the whole list shown." },
            },
            "required": ["action"],
        }),
        move |args, ctx| async move {
            let action = text(args.get("action"), 20);
            let Some(&(_, ask_as, done_as)) = ACTIONS.iter().find(|a| a.0 == action) else {
                let all: Vec<&str> = ACTIONS.iter().map(|a| a.0).collect();
                return Err(refused(format!("Say what to do: {}.", all.join(", "))));
            };
            let a = args.clone();
            let run = as_run(move || Box::pin(std::future::ready(propose(&a, action.clone(), ask_as, done_as))));
            let text = ask_first("mail_organize", args, help.own(&ctx), run, ctx.ask.clone()).await?.text;
            Ok(ToolDone::from(ToolResult { text, ..Default::default() }))
        },
    );
    saying(t, "One moment.")
}

fn propose(a: &Map<String, Value>, action: String, ask_as: &str, done_as: &'static str) -> Res<Asked> {
    let said =
        Some(text(a.get("which"), 200).to_lowercase()).filter(|s| !s.is_empty()).unwrap_or_else(|| "open".into());
    let list = shown_list();
    let picked: Vec<DeskItem> = if said == "open" || said == "this" {
        let Some(o) = desk_state().open else {
            return Err(refused("No conversation is open in Mail: name them by their numbers in the list."));
        };
        let hit = list.iter().find(|t| t.id == o.id && t.account == o.account).cloned();
        vec![hit.unwrap_or(DeskItem { account: o.account, id: o.id, subject: o.subject, ..DeskItem::default() })]
    } else if said == "all" {
        list.iter().take(50).cloned().collect()
    } else {
        let mut ks: Vec<f64> = vec![];
        for x in re!(r"[\s,;]+|and").split(&said).filter(|x| !x.is_empty()) {
            let k = js::number(&json!(x));
            if !ks.iter().any(|y| *y == k || (y.is_nan() && k.is_nan())) {
                ks.push(k);
            }
        }
        let mut out = vec![];
        for k in ks {
            let i = if k.fract() == 0.0 && k >= 1.0 { Some(k as usize - 1) } else { None };
            match i.and_then(|i| list.get(i)) {
                Some(t) => out.push(t.clone()),
                None => {
                    return Err(refused(format!(
                        "There's no number {} in the list (1 to {}).",
                        js::num(k),
                        list.len()
                    )));
                }
            }
        }
        out
    };
    if picked.is_empty() {
        return Err(refused("Nothing is listed to do that to."));
    }
    let can = writable();
    if let Some(bad) = picked.iter().find(|t| !can.contains(&t.account)) {
        return Err(refused(format!(
            "{} can only be read: the user connects it again in Settings → Accounts to organise it.",
            bad.account
        )));
    }
    let n = picked.len();
    let names: Vec<String> = picked
        .iter()
        .take(4)
        .map(|t| {
            format!("\"{}\"{}", t.subject, if t.from.is_empty() { String::new() } else { format!(" from {}", t.from) })
        })
        .collect();
    let more = if n > 4 { format!(" and {} more", n - 4) } else { String::new() };
    let names = names.join(", ") + &more;
    let (light, names2) = (LIGHT.contains(&action.as_str()), names.clone());
    let go: Soon<Res<String>> = Box::pin(async move {
        for t in &picked {
            move_thread(&t.account, &t.id, &action).await?;
        }
        desk_command(DeskOrder::Reload, false, None).await;
        let what = if n == 1 { names2 } else { plural(n, "conversation") };
        let bin = if action == "trash" {
            " (Gmail empties the bin after 30 days; it can be taken out again until then.)"
        } else {
            ""
        };
        Ok(format!("{done_as}: {what}.{bin}"))
    });
    // (A mark or a star on a few is put back the same way, so nobody is asked; what leaves the inbox is.)
    if light && n <= 5 {
        return Ok(Asked::Now(go));
    }
    let what = if n == 1 { names } else { format!("{}: {names}", plural(n, "conversation")) };
    Ok(Asked::Ask { ask: format!("{ask_as}: {what}?"), go })
}
