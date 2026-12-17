// Asking first, as own's tools do: what Mail's tools propose (done at once, or a question and what's done on a yes) put
// into own's words, whose ask_first asks in the chat or aloud and carries it out on the person's yes.
use crate::base::*;
use crate::own::OwnContext;
use crate::own::tools::{Answer, Args, OwnResult, Proposal, Run};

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
/// A tool's work as own runs it: again on a spoken yes, to see whether it would still do the same.
pub fn as_run(work: impl Fn() -> Soon<Res<Asked>> + 'static) -> Run {
    Rc::new(move |_: Args, _: OwnContext| {
        let work = work();
        Box::pin(async move {
            Ok(match work.await? {
                Asked::Done(text) => OwnResult::text(text).into(),
                Asked::Now(go) => OwnResult::text(go.await?).into(),
                Asked::Ask { ask, go } => Answer::Ask(Proposal::new(ask, async move { go.await.map(OwnResult::text) })),
            })
        })
    })
}
