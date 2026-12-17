// Organising a conversation: read or unread, archived, starred, spam, labelled, or in the bin.
use super::gmail::{Init, gmail, writable};
use super::threads::is_label;
use crate::base::*;

/// Organising a conversation: read or unread, archived, starred, spam, labelled ("label:<id>", "unlabel:<id>"), or
/// moved to the bin and back (Gmail empties the bin after 30 days; nothing is deleted for good from here).
pub async fn move_thread(email: &str, id: &str, action: &str) -> Res {
    if !re!(r"^[\w-]{6,40}$").is_match(id) {
        bail!("No such conversation.");
    }
    writable(email)?;
    if action == "trash" || action == "untrash" {
        gmail(email, &format!("/threads/{id}/{action}"), &Init::method("POST")).await?;
        return Ok(());
    }
    let mut split = action.split(':');
    let (verb, label) = (split.next().unwrap_or(""), split.next().unwrap_or(""));
    let (add, remove): (Vec<&str>, Vec<&str>) = if (verb == "label" || verb == "unlabel") && is_label(label) {
        if verb == "label" { (vec![label], vec![]) } else { (vec![], vec![label]) }
    } else {
        match action {
            "read" => (vec![], vec!["UNREAD"]),
            "unread" => (vec!["UNREAD"], vec![]),
            "archive" => (vec![], vec!["INBOX"]),
            "inbox" => (vec!["INBOX"], vec![]),
            "star" => (vec!["STARRED"], vec![]),
            "unstar" => (vec![], vec!["STARRED"]),
            "spam" => (vec!["SPAM"], vec!["INBOX"]),
            "notspam" => (vec!["INBOX"], vec!["SPAM"]),
            _ => bail!("That can't be done to a conversation."),
        }
    };
    gmail(
        email,
        &format!("/threads/{id}/modify"),
        &Init::post(json!({ "addLabelIds": add, "removeLabelIds": remove })),
    )
    .await?;
    Ok(())
}
