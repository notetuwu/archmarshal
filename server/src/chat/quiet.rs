// Conversation mode that doesn't answer everything (Settings: Replies, talk::Replies): the model writes [quiet] when
// nothing needs saying, which is never shown or spoken, and a bare "Done." after a step is dropped too, as small models
// say it whatever they're told. What the person must hear is said all the same: that something needs their OK, or
// didn't work.
use crate::base::*;
use crate::shared::types::{ModelMessage, ModelRole};
use crate::talk::{QUIET, TalkTurn};

/// A reply of this many letters or fewer is held back until it's known whether it's more than "Done."
const SHORT: usize = 24;

/// What of a reply is let through as it's written.
pub struct Quiet {
    on: bool,
    /// The reply follows a step, and how that went: "" (well), or what to say of it.
    after: Option<&'static str>,
    all: String,
    shown: usize,
}

fn filler(text: &str) -> bool {
    re!(r"(?i)^\W*(all |it.s |okay,? |ok,? )?(done|okay|ok|sure|got it|moved|closed|opened|all set|there you go|finished|erledigt|fertig)\W*$")
        .is_match(text)
}
/// What the last step's result means for the person, when the model says nothing of it.
fn of_step(result: &str) -> &'static str {
    if result.starts_with("Not done yet") {
        "That needs your OK: yes or no?"
    } else if result.starts_with("The tool failed") || result.contains("was NOT done") || result.contains("\nStopped: ")
    {
        "That didn't work."
    } else {
        ""
    }
}

impl Quiet {
    pub fn new(talk: Option<&TalkTurn>, messages: &[ModelMessage]) -> Quiet {
        let on = talk.is_some_and(TalkTurn::may_be_quiet);
        let last = messages.last().filter(|m| m.role == ModelRole::Tool);
        Quiet { on, after: last.map(|m| of_step(&m.content)), all: String::new(), shown: 0 }
    }
    /// The next words of the reply: what of it may be shown and said now.
    pub fn next(&mut self, words: &str) -> String {
        if !self.on {
            return words.to_string();
        }
        self.all.push_str(words);
        if self.shown == 0 && self.after.is_some() && js::len(&self.all) <= SHORT {
            return String::new();
        }
        // (Up to the mark, and not the start of one that may be coming.)
        let end = self.all.find(QUIET).unwrap_or_else(|| {
            let part = (1..QUIET.len()).rev().find(|n| self.all.ends_with(&QUIET[..*n]));
            self.all.len() - part.unwrap_or(0)
        });
        self.upto(end)
    }
    fn upto(&mut self, end: usize) -> String {
        let from = self.shown.min(end);
        self.shown = self.shown.max(end);
        self.all[from..end].to_string()
    }
    /// The reply is through (`calls`: with a step to do next): the last of it to show, and what's kept of it as said
    /// (None: as it is).
    pub fn end(&mut self, calls: bool) -> (String, Option<String>) {
        if !self.on {
            return (String::new(), None);
        }
        let end = self.all.find(QUIET).unwrap_or(self.all.len());
        let marked = end < self.all.len();
        let nothing = self.shown == 0
            && (js::trim(&self.all[..end]).is_empty() || (self.after == Some("") && filler(&self.all[..end])));
        if !nothing {
            let rest = self.upto(end);
            return (rest, marked.then(|| self.all[..end].to_string()));
        }
        if calls {
            return (String::new(), Some(String::new()));
        }
        match self.after {
            Some(say) if !say.is_empty() => (say.to_string(), Some(say.to_string())),
            _ => (String::new(), Some(QUIET.to_string())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::talk::Replies;

    /// What's shown of a reply that comes in these pieces, and what's kept of it.
    fn said(replies: Replies, tool: Option<&str>, pieces: &[&str]) -> (String, Option<String>) {
        let talk = TalkTurn { replies, ..TalkTurn::default() };
        let role = if tool.is_some() { ModelRole::Tool } else { ModelRole::User };
        let m = ModelMessage { role, content: tool.unwrap_or("hi").into(), ..ModelMessage::default() };
        let mut q = Quiet::new(Some(&talk), &[m]);
        let mut out: String = pieces.iter().map(|p| q.next(p)).collect();
        let (rest, kept) = q.end(false);
        out.push_str(&rest);
        (out, kept)
    }

    #[test]
    fn what_needs_no_reply_gets_none() {
        let quiet = Some(QUIET.to_string());
        let moved = Some("Done: the window is on screen 2.");
        assert_eq!(said(Replies::Needed, moved, &["Do", "ne."]), (String::new(), quiet.clone()));
        assert_eq!(said(Replies::Needed, moved, &["[qu", "iet]"]), (String::new(), quiet.clone()));
        assert_eq!(said(Replies::Rarely, None, &["[quiet]"]), (String::new(), quiet));
        assert_eq!(
            said(Replies::Needed, moved, &["Moved it.", " Discord is on screen two too."]).0,
            "Moved it. Discord is on screen two too."
        );
        assert_eq!(said(Replies::Needed, None, &["Yes."]).0, "Yes.", "an answer to a question");
        assert_eq!(said(Replies::Needed, None, &["It's four [", "or five]."]).0, "It's four [or five].");
        assert_eq!(said(Replies::Always, moved, &["Done."]).0, "Done.");
    }
    #[test]
    fn what_matters_is_said_all_the_same() {
        assert_eq!(
            said(Replies::Rarely, Some("Not done yet: this needs the user's OK."), &["[quiet]"]).0,
            "That needs your OK: yes or no?"
        );
        assert_eq!(said(Replies::Rarely, Some("The tool failed: no such window"), &["[quiet]"]).0, "That didn't work.");
        assert_eq!(said(Replies::Rarely, Some("The tool failed: x"), &["Done."]).0, "Done.");
    }
}
