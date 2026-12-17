// The model's part in Mail: writing an email from a few words, answering the conversation that's open, correcting or
// rewording a draft, and summing up a conversation. It only ever produces text for the person to read or edit: what
// is sent is what's in the message box when they press Send.
//
// Mail is private: as with the chat's mail tools, a model over the internet only gets it when Settings → Accounts
// allows that.
use crate::ai::{Ask, OnText, ask_model, find_model};
use crate::base::*;
use crate::google::thread_of;
use crate::shared::network::ModelPlace;
use crate::shared::types::{ModelMessage, ModelRole};
use crate::store::read_settings;
use serde::Deserialize;

pub const MAIL_TASKS: [&str; 6] = ["write", "fix", "shorter", "formal", "friendly", "translate"];
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct MailAsk {
    pub task: String,
    pub model: String,
    /// What's in the message box now.
    pub draft: Option<String>,
    /// What the person asked for ("say yes, but a week later"); for "translate", the language.
    pub instruction: Option<String>,
    /// The conversation it's about, when there is one, and the email being written (who to, the subject).
    pub account: Option<String>,
    pub thread: Option<String>,
    pub to: Option<String>,
    pub subject: Option<String>,
    pub forward: Option<bool>,
}

const BODY_ONLY: &str = "Answer with the email's text only: no subject line, no explanation before or after, no quotation marks around it, no Markdown.";
fn reword(task: &str) -> &'static str {
    match task {
        "fix" => {
            "Correct the spelling, grammar and punctuation of this email. Change nothing else: keep its wording, tone, language and line breaks."
        }
        "shorter" => {
            "Make this email shorter and more to the point. Keep everything that matters, its language and its tone."
        }
        "formal" => "Reword this email to be more formal and polite. Keep what it says and its language.",
        "friendly" => "Reword this email to be warmer and friendlier. Keep what it says and its language.",
        _ => "undefined",
    }
}

/// The conversation as the model reads it: its last few emails, newest last, cut to fit.
async fn conversation(account: &str, thread: &str) -> Res<String> {
    let t = thread_of(account, thread, false).await?;
    let last = &t.messages[t.messages.len().saturating_sub(4)..];
    // (No emails: 12,000 / 0 is Infinity in the TypeScript, and nothing is cut.)
    let room = 12_000usize.checked_div(last.len()).unwrap_or(usize::MAX);
    let each: Vec<String> = last
        .iter()
        .map(|m| {
            let who = if m.mine { "From the user".to_string() } else { format!("From {}", m.from) };
            let when = js::cut(&m.date, 16).replacen('T', " ", 1);
            format!("--- {who}, {when} ---\n{}", js::cut(&m.text, room))
        })
        .collect();
    Ok(format!("Subject: {}\n\n{}", t.subject, each.join("\n\n")))
}

/// Runs one task, handing the text on as it's written.
pub async fn mail_ai(ask: MailAsk, on_text: OnText, signal: &Signal) -> Res {
    let Some(found) = find_model(&ask.model) else {
        bail!("Pick a model first (the message box of the chat, or Settings → Local models or Online models).");
    };
    if found.provider.place == ModelPlace::Online && !read_settings().mail.cloud {
        bail!(
            "This model runs over the internet, and mail is only shown to models on this computer or your other computers. Pick one of those, or allow it in Settings → Accounts."
        );
    }
    let draft = js::cut(ask.draft.as_deref().unwrap_or(""), 20_000).to_string();
    let instruction = js::cut(js::trim(ask.instruction.as_deref().unwrap_or("")), 2000).to_string();
    let (account, thread) = (ask.account.clone().unwrap_or_default(), ask.thread.clone().unwrap_or_default());
    let about =
        if !account.is_empty() && !thread.is_empty() { conversation(&account, &thread).await? } else { String::new() };
    let mut system = format!("You help the user with their email. {BODY_ONLY}");
    let has_draft = !js::trim(&draft).is_empty();
    let forward = ask.forward == Some(true);
    let user = if ask.task == "translate" {
        if !has_draft {
            bail!("There's nothing to translate yet.");
        }
        // (Also an email being read, in Mail: all of it, as it stands.)
        let to = if instruction.is_empty() { "English" } else { &instruction };
        format!(
            "Translate this email into {to}. Translate all of it and add nothing; keep its tone and line breaks, and leave names, addresses and links as they are.\n\n{draft}"
        )
    } else if ask.task != "write" {
        if !has_draft {
            bail!("Write something first: there's nothing to reword yet.");
        }
        format!("{}\n\n{draft}", reword(&ask.task))
    } else {
        let sender = if account.is_empty() { "the sender" } else { &account };
        system += &format!(
            " Write as the user ({sender}), in the first person. Write in the language of the conversation, or of the user's request when there's no conversation, unless told otherwise. Match how formal the other side is. Never invent facts, dates, prices or promises: where something only the user knows is needed, put it in [square brackets] for them to fill in. End with a closing, and the user's name only if it shows in their own earlier emails."
        );
        let what = if !instruction.is_empty() {
            instruction.clone()
        } else if about.is_empty() {
            String::new()
        } else if forward {
            "Write a short note to go with this forwarded email.".into()
        } else {
            "Write a fitting reply to the last email.".into()
        };
        if what.is_empty() && !has_draft {
            bail!("Say in a few words what the email should say.");
        }
        let head = if !about.is_empty() {
            let what = if forward { "The email being forwarded" } else { "The conversation being answered" };
            format!("{what}:\n\n{about}")
        } else {
            let to = ask.to.as_deref().filter(|s| !s.is_empty()).map(|t| format!(" to {}", js::cut(t, 300)));
            let subject =
                ask.subject.as_deref().filter(|s| !s.is_empty()).map(|s| format!(", subject \"{}\"", js::cut(s, 300)));
            format!("A new email{}{}.", to.unwrap_or_default(), subject.unwrap_or_default())
        };
        let mut parts = vec![head];
        if has_draft {
            parts.push(format!("The user's draft so far:\n\n{draft}"));
        }
        let what = if what.is_empty() { "Finish and improve the draft." } else { &what };
        parts.push(format!("What the user wants: {what}"));
        parts.join("\n\n")
    };
    let messages = vec![
        ModelMessage { role: ModelRole::System, content: system, ..ModelMessage::default() },
        ModelMessage { role: ModelRole::User, content: user, ..ModelMessage::default() },
    ];
    let mut a = Ask::plain(found.provider, &found.model, messages, signal.clone());
    a.on_text = on_text;
    let answer = ask_model(a).await?;
    if js::trim(&answer.text).is_empty() {
        bail!("The model answered with nothing. Try again, or another model.");
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn refuses_without_a_model() {
        let _data = crate::store::testing::folder();
        task::run(async {
            let ask = MailAsk { task: "fix".into(), model: "nobody::none".into(), ..MailAsk::default() };
            let e = mail_ai(ask, Rc::new(|_: &str| {}), &Signal::new()).await.unwrap_err();
            assert!(e.message.starts_with("Pick a model first"), "{}", e.message);
        });
    }
}
