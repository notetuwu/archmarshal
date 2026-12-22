// The bubble's words coming as if typed: about ninety letters a second, faster when the model writes faster than that,
// and a text that goes on from the one being typed (an answer as it streams) goes on from where it was.
use std::time::Instant;

#[derive(Default)]
pub struct Typing {
    text: String,
    shown: usize,
    last: Option<Instant>,
}

impl Typing {
    /// The words to show now, and whether more are still to come.
    pub fn next(&mut self, full: &str) -> (String, bool) {
        if self.text.is_empty() || !full.starts_with(&self.text) {
            self.shown = 0;
        }
        self.text = full.to_string();
        let count = full.chars().count();
        let more = self.shown < count;
        if more {
            let now = Instant::now();
            let since = self.last.map_or(0.033, |t| now.duration_since(t).as_secs_f32());
            self.shown = (self.shown + ((since * 90.0) as usize).max(1).max((count - self.shown) / 25)).min(count);
            self.last = Some(now);
        } else {
            self.last = None;
        }
        (full.chars().take(self.shown).collect(), more)
    }
}

#[test]
fn words_come_and_an_answer_goes_on() {
    let mut t = Typing::default();
    let (first, more) = t.next("Switch it on.");
    assert!(more && first.len() < "Switch it on.".len());
    let mut shown = first;
    for _ in 0..40 {
        shown = t.next("Switch it on.").0;
    }
    assert_eq!(shown, "Switch it on.");
    assert!(t.next("Switch it on. Then").0.starts_with("Switch it on."), "a streaming answer goes on");
    assert!(t.next("Something else").0.len() < 5, "another text starts over");
}
