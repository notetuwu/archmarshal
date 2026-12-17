// Asking first, as own's tools do (own's askFirst): a change is proposed with its question, and carried out only on the
// person's yes: in a chat with its card (Allow, Deny), in conversation mode aloud.
use super::util::refused;
use crate::apps::AskPerson;
use crate::base::*;
use crate::own::{Kind, OwnContext};

/// What a tool that changes something answers: done at once, or a question and what's done on a yes.
pub enum Asked {
    Done(String),
    /// Nothing to ask: done right away.
    Now(Soon<Res<String>>),
    Ask {
        ask: String,
        go: Soon<Res<String>>,
    },
}
/// What conversation mode says (own's aloud).
fn aloud(ask: &str) -> String {
    format!(
        "Not done yet: this needs the user's OK. Ask them aloud, in one short question: \"{ask}\" Only after they answered in their own message, call change_confirm (allow true for yes, false for no)."
    )
}
/// The asking: `run`'s question put to the person, and its change carried out on their yes. (Mail's proposals are
/// never free, so the chat's mode doesn't let one through unasked.)
pub async fn ask_first(ctx: &OwnContext, run: Res<Asked>, ask: Option<AskPerson>) -> Res<String> {
    let (question, go) = match run? {
        Asked::Done(text) => return Ok(text),
        Asked::Now(go) => return go.await,
        Asked::Ask { ask, go } => (ask, go),
    };
    if ctx.kind == Kind::Talk {
        // (own keeps the proposal for change_confirm; its stubs don't offer that to others yet: see the report.)
        return Ok(aloud(&question));
    }
    let Some(ask) = ask else {
        return Err(refused(
            "The user can't be asked for their OK here, so this wasn't done. Tell them to ask for it in a chat.",
        ));
    };
    if !ask(question).await? {
        return Ok("The user said no: nothing was done. Don't try to get it done another way; ask them what they'd like instead.".into());
    }
    go.await
}
