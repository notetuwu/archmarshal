// The bubble's words as they come in: one after another, each fading in (or rising), faster when the model writes
// faster than that; or all that's there at once (Settings → Theme → Motion). A text that goes on from the one being
// shown (an answer as it streams) goes on from where it was.
use crate::shared::theme::WordsCome;
use std::time::{Duration, Instant};

/// From one word to the next, and how long a word takes to be in.
const PACE: Duration = Duration::from_millis(70);
const IN: f32 = 0.35;
/// With more words than this waiting they come faster.
const WAITING: usize = 12;

/// A word still coming in: where it is in the text (UTF-16, as Windows counts) and how far in it is, 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fresh {
    pub start: usize,
    pub len: usize,
    pub part: f32,
}

#[derive(Default)]
pub struct Typing {
    text: String,
    /// How far it's shown, in bytes: always the end of a word.
    shown: usize,
    /// The newest words (bytes) and when each came.
    coming: Vec<(usize, usize, Instant)>,
    next: Option<Instant>,
}

/// The next word from `from` on: where it starts and ends.
fn word(text: &str, from: usize) -> Option<(usize, usize)> {
    let start = from + text[from..].find(|c: char| !c.is_whitespace())?;
    let end = text[start..].find(char::is_whitespace).map_or(text.len(), |n| start + n);
    Some((start, end))
}

impl Typing {
    /// The words to show now, those of them still coming in, and whether it has to be drawn again.
    pub fn step(&mut self, full: &str, how: WordsCome, now: Instant) -> (String, Vec<Fresh>, bool) {
        if how == WordsCome::Plain {
            let new = self.text != full;
            (self.text, self.shown) = (full.to_string(), full.len());
            self.coming.clear();
            return (full.to_string(), Vec::new(), new);
        }
        if self.text.is_empty() || !full.starts_with(&self.text) {
            (self.shown, self.next) = (0, None);
            self.coming.clear();
        }
        self.text = full.to_string();
        // (The last word may have come in half: the rest of it joins it.)
        if self.shown > 0 {
            let rest = full[self.shown..].find(char::is_whitespace).unwrap_or(full.len() - self.shown);
            self.shown += rest;
            if let Some(last) = self.coming.last_mut() {
                last.1 = last.1.max(self.shown);
            }
        }
        let waiting = full[self.shown..].split_whitespace().count();
        let pace = if waiting > WAITING { PACE * WAITING as u32 / waiting as u32 } else { PACE };
        // (After a pause the next word comes now, not all that the pause had time for.)
        let mut due = self.next.filter(|t| *t + PACE * 2 > now).unwrap_or(now);
        while due <= now
            && let Some((start, end)) = word(full, self.shown)
        {
            self.coming.push((start, end, due));
            self.shown = end;
            due += pace;
        }
        self.next = (due > now).then_some(due);
        let part = |came: Instant| (now.saturating_duration_since(came).as_secs_f32() / IN).min(1.0);
        self.coming.retain(|c| part(c.2) < 1.0);
        let left = word(full, self.shown).is_some();
        let text = if left { full[..self.shown].to_string() } else { full.to_string() };
        let wide = |s: &str| s.encode_utf16().count();
        let fresh = self
            .coming
            .iter()
            .map(|c| Fresh { start: wide(&full[..c.0]), len: wide(&full[c.0..c.1]), part: part(c.2) })
            .collect::<Vec<_>>();
        let more = left || !fresh.is_empty();
        (text, fresh, more)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_come_and_an_answer_goes_on() {
        let (mut t, start) = (Typing::default(), Instant::now());
        let at = |ms| start + Duration::from_millis(ms);
        let (first, fresh, more) = t.step("Switch it on.", WordsCome::Fade, at(0));
        assert_eq!((first.as_str(), fresh.len(), more), ("Switch", 1, true));
        let (then, fresh, _) = t.step("Switch it on.", WordsCome::Fade, at(75));
        assert_eq!((then.as_str(), fresh[1].start, fresh[1].len), ("Switch it", 7, 2));
        assert!(fresh[0].part > fresh[1].part, "the older word is further in");
        t.step("Switch it on.", WordsCome::Fade, at(200));
        let (all, fresh, more) = t.step("Switch it on.", WordsCome::Fade, at(900));
        assert_eq!((all.as_str(), fresh.len(), more), ("Switch it on.", 0, false));
        // An answer that streams goes on, a word that came in half is made whole, and another text starts over.
        t.step("Switch it on. Th", WordsCome::Fade, at(1000));
        assert_eq!(t.step("Switch it on. Then ü", WordsCome::Fade, at(1010)).0, "Switch it on. Then");
        assert_eq!(t.step("Something else", WordsCome::Rise, at(1020)).0, "Something");
    }

    #[test]
    fn at_once_is_at_once() {
        let mut t = Typing::default();
        assert_eq!(t.step("Switch it on.", WordsCome::Plain, Instant::now()), ("Switch it on.".into(), vec![], true));
        assert!(!t.step("Switch it on.", WordsCome::Plain, Instant::now()).2);
    }
}
