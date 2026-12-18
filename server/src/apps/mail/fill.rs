// The email being written changed (mail_fill, leaving what the person typed since) and read back (mail_read_draft).
use super::util::{NO_PAGE, NOT_OPEN, SEEN, compose_now, compose_text, plural, refused, text, words};
use super::{Help, saying};
use crate::apps::{LiveTool, RunContext, ToolDone, tool};
use crate::base::*;
use crate::mail_desk::{desk_command, desk_pages};
use crate::shared::mail_desk::{ComposeField, DeskCompose, DeskOrder, Fill, Replace};
use crate::shared::protocol::ToolResult;
use indexmap::IndexMap;

fn not_open() -> Fail {
    refused(if desk_pages() > 0 { NOT_OPEN.to_string() } else { format!("{NO_PAGE} {NOT_OPEN}") })
}
fn field(c: &DeskCompose, f: ComposeField) -> &str {
    match f {
        ComposeField::To => &c.to,
        ComposeField::Cc => &c.cc,
        ComposeField::Bcc => &c.bcc,
        ComposeField::Subject => &c.subject,
        ComposeField::Body => &c.body,
    }
}

/// mail_fill: the email being written changed.
pub fn fill_tool(help: Help) -> LiveTool {
    let t = tool(
        "mail_fill",
        "Writing the email",
        false,
        "Changes the email being written in Mail's compose window, which the user watches (and may type into too): set to, cc, bcc or the subject; set the whole text (`body`, e.g. a shorter or reworded version), add a paragraph under it (`add`), or change one passage (`replace_text` → `with_text`). Give only what changes. A field the user changed themselves since you last read it is left as they wrote it, and you're told: then write your change again with their words in it. Read the current text with mail_read_draft before rewriting it.",
        json!({
            "type": "object",
            "properties": {
                "to": { "type": "string", "description": "All addresses it goes to (replaces what's there)." },
                "cc": { "type": "string", "description": "All addresses copied (replaces what's there)." },
                "bcc": { "type": "string", "description": "All blind copies (replaces what's there)." },
                "subject": { "type": "string", "description": "The new subject." },
                "body": { "type": "string", "description": "The whole new text, plain, with greeting and closing (replaces the text; the signature stays)." },
                "add": { "type": "string", "description": "A paragraph to add at the end of the text." },
                "replace_text": { "type": "string", "description": "A passage of the text, exactly as it is now, to change." },
                "with_text": { "type": "string", "description": "What replaces that passage (empty: it's taken out)." },
            },
        }),
        move |args, ctx| async move { fill(help, args, ctx).await },
    );
    saying(t, "Writing that in.")
}

async fn fill(help: Help, args: Map<String, Value>, ctx: RunContext) -> Res<ToolDone> {
    let front = help.own(&ctx).by_person;
    let Some(now) = compose_now(false).await else { return Err(not_open()) };
    let s = |k: &str| args.get(k).and_then(Value::as_str);
    let tidy = |v: &str, max: usize| js::cut(js::trim(&v.replace("\r\n", "\n")), max).to_string();
    let mut set = Fill::default();
    for (k, slot) in [("to", &mut set.to), ("cc", &mut set.cc), ("bcc", &mut set.bcc), ("subject", &mut set.subject)] {
        if s(k).is_some() {
            *slot = Some(text(args.get(k), if k == "subject" { 300 } else { 1000 }));
        }
    }
    if let Some(b) = s("body") {
        set.body = Some(tidy(b, 20_000));
    }
    if let Some(a) = s("add").filter(|a| !js::trim(a).is_empty()) {
        set.add = Some(tidy(a, 10_000));
    }
    if let Some(r) = s("replace_text").filter(|r| !r.is_empty()) {
        set.replace = Some(Replace { find: r.to_string(), with: s("with_text").unwrap_or("").to_string() });
    }
    if set == Fill::default() {
        return Err(refused("Give what changes: to, cc, bcc, subject, body, add, or replace_text with with_text."));
    }
    // (What the model knew it as: what the person changed since stays theirs. A field it was never shown, and that
    // holds something, isn't written over unseen either.)
    let was = SEEN.with_borrow(|s| s.get(&ctx.context.chat).cloned());
    let given = [
        (ComposeField::To, set.to.is_some()),
        (ComposeField::Cc, set.cc.is_some()),
        (ComposeField::Bcc, set.bcc.is_some()),
        (ComposeField::Subject, set.subject.is_some()),
        (ComposeField::Body, set.body.is_some()),
    ];
    let base: IndexMap<ComposeField, String> = given
        .into_iter()
        .filter(|(_, on)| *on)
        .map(|(f, _)| {
            let v = match &was {
                Some(w) => field(w, f).to_string(),
                None if !js::trim(field(&now, f)).is_empty() => "\u{0}(not seen)".into(),
                None => field(&now, f).to_string(),
            };
            (f, v)
        })
        .collect();
    let Some(ack) = desk_command(DeskOrder::Fill { set, base }, front, None).await else {
        return Err(refused(format!("{NO_PAGE} {NOT_OPEN}")));
    };
    if !ack.ok {
        return Err(refused(ack.error.clone().unwrap_or_else(|| "The compose window didn't take that.".into())));
    }
    let c = ack.compose.clone().flatten().unwrap_or(now);
    let kept = ack.kept.clone().unwrap_or_default();
    SEEN.with_borrow_mut(|s| s.insert(ctx.context.chat.clone(), c.clone()));
    let changed = match ack.changed.as_ref().filter(|c| !c.is_empty()) {
        Some(c) => format!("Changed: {}.", c.join(", ")),
        None => "Nothing changed.".into(),
    };
    let left = if kept.is_empty() {
        String::new()
    } else {
        let why = if kept.iter().any(|k| k == "replace") {
            "wrote it (the passage to change isn't in the text any more)"
        } else {
            "changed it themselves since you last saw it"
        };
        let fields: Vec<&str> = kept.iter().filter(|k| *k != "replace").map(String::as_str).collect();
        let fields = if fields.is_empty() { "the text".to_string() } else { fields.join(", ") };
        format!(
            " Left as the user {why}: {fields}. Their version is below: if your change is still wanted, make it again on that, keeping what they wrote."
        )
    };
    let text = format!("{changed}{left} The email now:\n{}", compose_text(&c));
    Ok(ToolDone::from(ToolResult { text, card: None, open: help.shown(front) }))
}

/// mail_read_draft: the email being written read back.
pub fn read_draft_tool() -> LiveTool {
    let t = tool(
        "mail_read_draft",
        "Reading the draft",
        false,
        "Reads the email being written in Mail's compose window as it is now, with what the user typed into it themselves: who it goes to, the subject and the text. Use it before rewriting the text, and to read it out when the user asks.",
        json!({ "type": "object", "properties": {} }),
        |_args, ctx| async move {
            let Some(now) = compose_now(false).await else { return Err(not_open()) };
            SEEN.with_borrow_mut(|s| s.insert(ctx.context.chat.clone(), now.clone()));
            let text = format!(
                "The email being written ({}, not sent):\n{}",
                plural(words(&now.body), "word"),
                compose_text(&now)
            );
            Ok(ToolResult { text, ..Default::default() }.into())
        },
    );
    saying(t, "Let me look at the draft.")
}
