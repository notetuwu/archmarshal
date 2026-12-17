// Voice input's text where two pieces of it meet (server/voice/; conversation mode's two goes sent as one, Talk.tsx).
pub use crate::shared::voice_names::{KnownName, correct_names, sound_of};

/// `a` and then `b`, said in one go. `forced`: the cut between them fell where no pause was, so the word it went
/// through may be in both: written once.
pub fn join_text(a: &str, b: &str, forced: bool) -> String {
    let _ = (a, b, forced);
    todo!()
}
/// What conversation mode heard in two goes because the person paused, sent as one message: `a` said first.
pub fn join_said(a: &str, b: &str) -> String {
    let _ = (a, b);
    todo!()
}
/// Words that a sentence hardly ever ends on: after one, more is coming.
pub fn goes_on(word: &str) -> bool {
    let _ = word;
    todo!()
}
