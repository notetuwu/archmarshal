// What a turn's watcher keeps: the files changed that can be seen on a page, whether the page was opened since, how
// often the model tried to show the change, and what came of it. One per chat that's at work.
use super::build::{BUILT, REVIEWS};
use super::files::{Sort, sort_of};
use super::words::{kept_names, seen_words};
use crate::ai::Found;
use crate::base::*;
use crate::code::circles::is_edit;
use crate::shared::types::Picture;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};

/// A changed file: the lines that came and went since the turn began, and its text now.
#[derive(Clone, Debug)]
pub struct Changed {
    pub file: String,
    pub sort: Sort,
    pub added: Vec<String>,
    pub removed: Vec<String>,
    pub now: String,
}
#[derive(Default)]
pub(super) struct Inner {
    /// The files changed, each with its text before the first change.
    pub(super) edited: Vec<(String, Sort, String)>,
    /// A page was opened since the last change; and opening one (or starting something for it) was tried at all.
    pub(super) opened: bool,
    pub(super) tried: bool,
    pub(super) confirmed: bool,
    /// It can't be shown, needn't be, or was tried often enough: nothing more is asked.
    pub(super) settled: bool,
    pub(super) fails: u32,
    pub(super) excuses: u32,
    pub(super) sent_back: u32,
    pub(super) told_of_jobs: bool,
    /// Calls since the last change.
    pub(super) since: u32,
    /// Something new was made (build.rs): the lines of the files made this turn, whether it took a picture since the
    /// last change, its last pictures, and how often it was reviewed.
    pub(super) made: usize,
    pub(super) looked: bool,
    pub(super) looks: Vec<Picture>,
    pub(super) reviews: u32,
    /// The base was reviewed early; what the last review named, and whether it found it ready.
    pub(super) early: bool,
    pub(super) faults: String,
    pub(super) ready: bool,
    /// The parts on its to-do list that aren't done (`listed`: it wrote one; `list_asked`: it was told to, once); it
    /// was told once to have the base reviewed.
    pub(super) open: Vec<String>,
    pub(super) listed: bool,
    pub(super) list_asked: bool,
    /// Edits since the list was last written, and how often it was told to update it (ticked.rs).
    pub(super) edits: u32,
    pub(super) pokes: u32,
    /// What it's told after the call under way (brief.rs).
    pub(super) late: Option<String>,
    pub(super) hinted: bool,
    /// Its brief was looked at (brief.rs).
    pub(super) briefed: bool,
    pub(super) brief_asked: bool,
    /// Calls this turn, and how often it was told to wrap up (build.rs).
    pub(super) calls: u32,
    pub(super) wraps: u32,
    pub(super) queue: super::queue::Queue,
}
impl Inner {
    /// What it made was reviewed (until found ready, or as often as there is), and looked at since it last changed.
    pub(super) fn build_done(&self) -> bool {
        self.reviews > 0 && self.looked && (self.ready || self.reviews >= REVIEWS)
    }
}
/// What a turn keeps of a change that's to be shown on the page.
pub struct Shown {
    pub(super) folder: String,
    /// The person's message, and the chat's model (for the reviewer).
    pub(super) asked: String,
    pub(super) found: Option<Found>,
    pub(super) s: RefCell<Inner>,
}
/// Tries to confirm that may fail in a turn.
pub(super) const TRIES: u32 = 3;

thread_local! {
    static SHOWN: RefCell<HashMap<String, Rc<Shown>>> = RefCell::default();
}
/// The person said not to: "don't test it", "no need to open the browser", "without checking".
pub fn not_wanted(asked: &str) -> bool {
    re!(r"(?i)\b(do not|don['’]?t|no need to|needn['’]?t|without|skip|stop)\s+(bother\s+)?(to\s+)?((check|test|verify|confirm|open|start|run|launch|look)(ing)?\s+(it|this|that|anything|in|on|at|the (page|app|browser|server|site|change|result))\b|(checking|testing|verifying)\b|(the )?(check|tests?|browser)\b)").is_match(asked)
}
/// A turn of this chat starts: its changes are watched from here on.
pub fn watch(chat: &str, folder: &str, asked: &str, found: Option<Found>) -> Rc<Shown> {
    let s = Rc::new(Shown { folder: folder.into(), asked: asked.into(), found, s: RefCell::default() });
    SHOWN.with_borrow_mut(|m| m.insert(chat.into(), s.clone()));
    s
}
pub fn shown_of(chat: &str) -> Option<Rc<Shown>> {
    SHOWN.with_borrow(|m| m.get(chat).cloned())
}
/// That turn is over (a later one's watcher stays).
pub fn forget(chat: &str, mine: &Rc<Shown>) {
    SHOWN.with_borrow_mut(|m| {
        if m.get(chat).is_some_and(|s| Rc::ptr_eq(s, mine)) {
            m.remove(chat);
        }
    });
}

fn read(file: &str) -> String {
    std::fs::read_to_string(file).unwrap_or_default().replace("\r\n", "\n")
}
/// The lines of `a` that `b` doesn't have.
fn but(a: &str, b: &str) -> Vec<String> {
    let b: HashSet<&str> = b.lines().map(str::trim).collect();
    a.lines().filter(|l| !l.trim().is_empty() && !b.contains(l.trim())).map(String::from).collect()
}

impl Shown {
    /// A call ran (the PostToolUse hook). `gave`: the tool's answer as the harness has it (after a Write, the file as
    /// it was is in it).
    pub fn after(&self, tool: &str, input: &Value, gave: &Value) {
        self.s.borrow_mut().calls += 1;
        if is_edit(tool) {
            return self.edited(tool, input, gave);
        }
        let mut s = self.s.borrow_mut();
        s.since += 1;
        if tool == "TodoWrite" {
            let all = input["todos"].as_array().cloned().unwrap_or_default();
            let open = all.iter().filter(|t| t["status"] != "completed");
            s.open = open.map(|t| t["content"].as_str().unwrap_or("").to_string()).collect();
            (s.listed, s.edits) = (true, 0);
        } else if tool == "mcp__archmarshal__browser_open" {
            (s.opened, s.tried) = (true, true);
        } else if input["run_in_background"] == Value::Bool(true) {
            s.tried = true;
        }
    }
    fn edited(&self, tool: &str, input: &Value, gave: &Value) {
        let file = input["file_path"].as_str().unwrap_or("");
        let Some(sort) = sort_of(file, &self.folder).filter(|_| !file.is_empty()) else { return };
        let text = |v: &Value| v.as_str().unwrap_or("").replace("\r\n", "\n");
        // (An edit's answer has the file as it was; if not, the edit is undone in the file as it is.)
        let was = if tool == "Write" || gave["originalFile"].is_string() {
            text(&gave["originalFile"])
        } else {
            read(file).replacen(&text(&input["new_string"]), &text(&input["old_string"]), 1)
        };
        let mut s = self.s.borrow_mut();
        s.edits += 1;
        (s.opened, s.confirmed, s.since, s.looked) = (false, false, 0, false);
        s.looks.clear();
        // (The last one changed stands last; its first text stays.)
        let was = s.edited.iter().position(|e| e.0 == file).map_or(was, |at| s.edited.remove(at).2);
        s.edited.push((file.into(), sort, was));
        let new = s.edited.iter().filter(|e| e.2.is_empty());
        s.made = new.map(|e| read(&e.0).lines().count()).sum();
    }
    /// The changed files as they are now (one that's as it was before isn't changed).
    pub(super) fn changed(&self) -> Vec<Changed> {
        let all = self.s.borrow().edited.clone();
        let all = all.into_iter().map(|(file, sort, was)| {
            let now = read(&file);
            Changed { added: but(&now, &was), removed: but(&was, &now), file, sort, now }
        });
        all.filter(|c| !c.added.is_empty() || !c.removed.is_empty()).collect()
    }
    /// A change that can be seen hasn't been shown yet, and it's still worth trying.
    pub fn pending(&self) -> bool {
        let s = self.s.borrow();
        let done = if s.made >= BUILT { s.build_done() } else { s.confirmed };
        !s.edited.is_empty() && !done && !s.settled
    }
    /// The last file changed that can be seen on a page, when the change was never shown there.
    pub fn unproven(&self) -> Option<String> {
        let changed = self.changed();
        changed
            .last()
            .filter(|_| if self.built() { !self.build_done() } else { !self.s.borrow().confirmed })
            .map(|c| c.file.clone())
    }
    /// The names the change brought that what the browser loaded must have (none known: an empty list).
    pub(super) fn names(changed: &[Changed]) -> Vec<String> {
        let before: Vec<String> = changed.iter().flat_map(|c| kept_names(&c.removed, c.sort)).collect();
        let now = changed.iter().flat_map(|c| kept_names(&c.added, c.sort));
        now.filter(|w| !before.contains(w)).take(12).collect()
    }
    /// The words the change brought that a person sees.
    pub(super) fn words(changed: &[Changed]) -> Vec<String> {
        changed.iter().flat_map(|c| seen_words(&c.added, c.sort)).take(6).collect()
    }
}
