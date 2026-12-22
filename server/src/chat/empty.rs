// A turn that ended without an answer: the model stopped after a thought, after a step, or with nothing at all (models
// on this computer do now and then). It used to end as if all was well, and the person waited for nothing.
use super::Turn;
use crate::base::*;
use crate::shared::code::{StepKind, StepStatus};
use crate::shared::types::Part;

/// What to say when the turn's work ended well but its answer has no last word; None: it has one, or needs none.
pub fn no_last_word(t: &Turn) -> Option<Fail> {
    // (A conversation may hold its tongue on purpose, a loop judges its rounds itself, research writes a report.)
    if t.signal.aborted() || t.talk.is_some() || t.req.research || t.chat.borrow().r#loop.is_some() {
        return None;
    }
    why(&t.parts.borrow()).map(|w| fail!("{w}"))
}
pub(super) fn why(parts: &[Part]) -> Option<&'static str> {
    // (A helper's own steps, and a note that the conversation was summed up, aren't the answer's end.)
    let last = parts.iter().rev().find(|p| match p {
        Part::Summary { .. } => false,
        Part::Code(s) => s.parent.is_none(),
        Part::Text { text } | Part::Thinking { text } => !js::trim(text).is_empty(),
        _ => true,
    });
    match last {
        None if parts.iter().any(|p| matches!(p, Part::Text { .. })) => None,
        None => Some("The model stopped without an answer. Try again."),
        Some(Part::Thinking { .. }) => {
            Some("The model only thought and then stopped, without an answer. Say “go on” to continue.")
        }
        // (What it asked the person, or was refused, is an end of its own.)
        Some(Part::Code(s))
            if s.status != StepStatus::Denied && !matches!(s.kind, StepKind::Question | StepKind::Plan) =>
        {
            Some("The model stopped after this step without a last word. Say “go on” to continue.")
        }
        // (A tool that showed a card, or made something, has said it.)
        Some(Part::Tool(p)) if p.card.is_none() && p.made.is_none() => {
            Some("The model stopped after this step without an answer. Say “go on” to continue.")
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::why;
    use crate::shared::code::{CodeStep, StepKind, StepStatus};
    use crate::shared::types::Part;

    fn step(kind: StepKind, status: StepStatus, parent: Option<&str>) -> Part {
        Part::Code(CodeStep { kind, status, parent: parent.map(String::from), ..CodeStep::default() })
    }
    #[test]
    fn an_answer_without_a_last_word_is_told() {
        let run = || step(StepKind::Run, StepStatus::Done, None);
        assert!(why(&[]).unwrap().contains("without an answer"));
        assert!(why(&[Part::text("Hi"), Part::Thinking { text: "hm".into() }]).unwrap().contains("only thought"));
        assert!(why(&[Part::text("I'll look."), run()]).is_some());
        assert!(why(&[run(), Part::text(" ")]).is_some(), "a blank isn't a word");
        assert!(why(&[run(), Part::text("Done.")]).is_none());
        assert!(why(&[Part::text("Done."), step(StepKind::Run, StepStatus::Done, Some("h1"))]).is_none());
        assert!(why(&[step(StepKind::Run, StepStatus::Denied, None)]).is_none());
        assert!(why(&[step(StepKind::Plan, StepStatus::Done, None)]).is_none());
        assert!(why(&[Part::text("")]).is_none(), "empty on purpose");
    }
}
