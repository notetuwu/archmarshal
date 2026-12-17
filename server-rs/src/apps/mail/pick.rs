// The conversation the person means: by its number in the list shown, next or previous, an id, or the one open.
use super::query::shown_list;
use super::util::{accounts, refused, text};
use crate::apps::RunContext;
use crate::base::*;
use crate::google::thread_of;
use crate::mail_desk::desk_state;

pub struct Picked {
    pub account: String,
    pub id: String,
    /// Its place in the list (from 1; 0: not in it), and how long the list is.
    pub at: usize,
    pub of: usize,
}
const ORDINALS: [&str; 10] = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/// The conversation meant: by its number in the list shown, "next"/"previous" from the one open, its id, the one the
/// person picked to ask about, or the one open in Mail.
pub async fn pick(which: Option<&Value>, account: Option<&Value>, ctx: &RunContext) -> Res<Picked> {
    let said = text(which, 60).to_lowercase();
    let list = shown_list();
    let open = desk_state().open;
    let n = list.len();
    let at = |i: isize| -> Res<Picked> {
        match usize::try_from(i).ok().and_then(|i| list.get(i).map(|t| (i, t))) {
            Some((i, t)) => Ok(Picked { account: t.account.clone(), id: t.id.clone(), at: i + 1, of: n }),
            None if n > 0 => {
                Err(refused(format!("There's no number {}: the list has {n}. Name one from 1 to {n}.", i + 1)))
            }
            None => Err(refused("Nothing is listed yet: search first with mail_search.")),
        }
    };
    let bare = re!(r"\s*(one|email|mail)$").replace(&said, "");
    let ordinal = ORDINALS.iter().position(|o| *o == bare);
    if re!(r"^\d{1,2}$").is_match(&said) {
        return at(said.parse::<isize>().unwrap_or(0) - 1);
    }
    if let Some(o) = ordinal {
        return at(o as isize);
    }
    if said == "last" || said == "oldest" {
        return at(n as isize - 1);
    }
    if said == "newest" || said == "latest" || said == "top" {
        return at(0);
    }
    let place_of_open =
        || open.as_ref().and_then(|o| list.iter().position(|t| t.id == o.id && t.account == o.account));
    if matches!(said.as_str(), "next" | "previous" | "prev" | "back") {
        let Some(now) = place_of_open() else { return at(0) };
        let to = if said == "next" { now as isize + 1 } else { now as isize - 1 };
        if to < 0 || to >= n as isize {
            let end = if to < 0 { "first" } else { "last" };
            return Err(refused(format!("That was the {end} in the list ({} of {n}).", now + 1)));
        }
        return at(to);
    }
    if !said.is_empty() && re!(r"^[\w-]{6,40}$").is_match(&said) {
        if let Some(i) = list.iter().position(|t| t.id == said) {
            return at(i as isize);
        }
        // (An id from an earlier answer: the conversation, or the conversation an email is in.)
        for a in accounts(account)? {
            for by_message in [true, false] {
                if let Ok(t) = thread_of(&a, &said, by_message).await {
                    return Ok(Picked { account: a, id: t.id, at: 0, of: n });
                }
            }
        }
        return Err(refused(format!("There's no email {said}. Give its number in the list instead.")));
    }
    let picked = ctx.context.focus.as_ref();
    let field = |k: &str| picked.and_then(|p| p.get(k)).filter(|v| js::truthy(v)).map(js::text);
    if said.is_empty()
        && let (Some(a), Some(id)) = (field("account"), field("id"))
    {
        let t = thread_of(&a, &id, true).await?;
        return Ok(Picked { account: a, id: t.id, at: 0, of: n });
    }
    if said.is_empty()
        && let Some(o) = &open
    {
        let i = place_of_open().map_or(0, |i| i + 1);
        return Ok(Picked { account: o.account.clone(), id: o.id.clone(), at: i, of: n });
    }
    Err(refused(if said.is_empty() {
        "Which email? Give its number in the list shown (mail_search first).".to_string()
    } else {
        format!("\"{said}\" isn't one I can find: give its number in the list (1 to {n}).")
    }))
}
