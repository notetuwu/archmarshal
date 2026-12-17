// What every part of a loop shares: its limits, the errors that end a driver, a loop's state as the server keeps it
// (Entry, Mine), and small helpers for text and waiting.
use crate::base::task::Shared;
use crate::base::{Fail, Res, Signal, Timer, js};
use crate::shared::loops::{LoopRound, LoopState, LoopStatus};
use crate::shared::types::Picture;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::cell::RefCell;
use std::collections::HashSet;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::LazyLock;

pub fn loops_dir() -> PathBuf {
    crate::store::data().join("loops")
}
use LoopStatus::*;
/// While it's one of these, a driver is (or should be) at work on it.
pub const ACTIVE: &[LoopStatus] = &[Planning, Building, Checking, Judging, Waiting, Holding];
/// The ones that count as work, for the minutes.
pub const WORKING: &[LoopStatus] = &[Planning, Building, Checking, Judging];
/// (For trying it out: every wait is divided by this.)
pub static PACE: LazyLock<f64> = LazyLock::new(|| {
    let n = std::env::var("LOOP_PACE").ok().and_then(|v| v.trim().parse::<f64>().ok()).unwrap_or(0.0);
    if n.is_finite() && n > 1.0 { n } else { 1.0 }
});
/// Strata crawls below this many tokens a second, or with more than this many megabytes a second over the bus.
pub const SLOW_TOK: f64 = 12.0;
pub const BUS_MB: f64 = 4000.0;

/// Stopped from outside (the person's stop or pause, the server going down): the state says which; nothing to add.
pub fn stopped() -> Fail {
    Fail::kind("Stopped", "Stopped")
}
/// It can't go on.
pub fn failed(why: impl Into<String>) -> Fail {
    Fail::kind("Failed", why)
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Nudge {
    pub round: i64,
    pub why: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Before {
    pub errors: Vec<String>,
    pub looks: IndexMap<String, Value>,
}
/// What only this module needs of a loop, beside the chat's own LoopState (data/loops/<chat>/state.json).
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Mine {
    /// The builder's model.
    pub model: String,
    /// The person's notes that the builder hasn't been given yet.
    pub says: Vec<String>,
    /// The items the builder says are met.
    pub claims: IndexMap<String, bool>,
    /// After each verdict: which items were still open (their ids, joined). Three the same in a row: it stalls.
    pub opens: Vec<String>,
    /// The pictures sent with the ask: given to the builder with its first round.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub images: Option<Vec<Picture>>,
    /// Where the open round is ("build", "check", "judge"): a loop that's taken up again goes on from here.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase: Option<String>,
    /// The copy's commit when the open round began.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub head: Option<String>,
    /// The builder called loop_done this round, with this summary.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub said_done: Option<String>,
    /// The round that is told to change its approach, and why; `stuck`: that didn't help either.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub nudge: Option<Nudge>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub stuck: Option<String>,
    /// The person changed the list since the judge last looked; `looked`: the builder used its browser since.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub edited: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub looked: Option<bool>,
    /// When this loop last restarted Strata.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub strata_restart: Option<i64>,
    /// The person said how many rounds at the most (else a small task gets few).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rounds_given: Option<bool>,
    /// How the project's page was before the first round, when it could be looked at then (`based`: that was tried):
    /// what its console said, and what was measurably wrong with its looks (each finding with its number, by the
    /// finding without its numbers). Only what's new or worse since is the work's.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub based: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub before: Option<Before>,
    /// How many verdicts in a row left items open only for want of proof; `finished`: it looks done (see `arguing`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub proof: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub finished: Option<bool>,
    /// What else the file had: kept as it was.
    #[serde(flatten)]
    pub rest: Map<String, Value>,
}

/// A loop that this server knows: the chat's state as it is now (what's on disk is a copy of it), and its driver.
pub struct Entry {
    pub chat_id: String,
    pub s: RefCell<Inner>,
}
pub type E = Rc<Entry>;
#[derive(Default)]
pub struct Inner {
    pub l: LoopState,
    pub mine: Mine,
    pub driving: bool,
    pub ctrl: Option<Signal>,
    /// Its driver, until it has ended.
    pub over: Option<Shared<()>>,
    /// The ports of this computer that something listened on before the open round's turn (None: not known).
    pub ports_before: Option<HashSet<String>>,
    /// Since when the minutes count (0: they don't).
    pub work_since: i64,
    /// Its open round was cut off by the server stopping.
    pub cut: bool,
    /// Strata crawls: why. It waits before the next call to the model.
    pub crawl: Option<String>,
    /// The minutes ran out during a turn, which was stopped for it.
    pub time_up: bool,
    /// What the last checks wrote, in full length, for the judge.
    pub outputs: Option<IndexMap<String, String>>,
    pub beat: Option<Timer>,
}
impl Entry {
    pub fn new(chat_id: &str, l: LoopState, mine: Mine) -> E {
        Rc::new(Entry { chat_id: chat_id.into(), s: RefCell::new(Inner { l, mine, ..Inner::default() }) })
    }
    /// Its state, to read or change (never across an await, nor around a call that saves).
    pub fn with<T>(&self, f: impl FnOnce(&mut Inner) -> T) -> T {
        f(&mut self.s.borrow_mut())
    }
    /// The driver's signal (a stopped one when it has none: e.ctrl!.signal).
    pub fn signal(&self) -> Signal {
        self.s.borrow().ctrl.clone().unwrap_or_default()
    }
    pub fn status(&self) -> LoopStatus {
        self.s.borrow().l.status
    }
    /// The open round (the last).
    pub fn round<T>(&self, n: usize, f: impl FnOnce(&mut LoopRound) -> T) -> T {
        f(&mut self.s.borrow_mut().l.rounds[n])
    }
}

pub fn dir_of(chat_id: &str) -> PathBuf {
    let safe: String = chat_id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').collect();
    loops_dir().join(safe)
}
/// One line, at most `n` characters (with "…" when cut).
pub fn cut_to(s: &str, n: usize) -> String {
    let one = js::one_line(s);
    if js::len(&one) > n { format!("{}…", js::cut(&one, n - 1)) } else { one }
}
/// The end of a text, at most `n` characters.
pub fn tail(s: &str, n: usize) -> String {
    if js::len(s) > n { format!("…{}", js::from(s, -(n as isize))) } else { s.to_string() }
}
/// Waits, unless the signal stops it first (then: Stopped).
pub async fn pause(ms: u64, signal: &Signal) -> Res {
    if signal.aborted() {
        return Err(stopped());
    }
    let ms = (ms as f64 / *PACE) as u64;
    signal.race(crate::base::sleep(ms)).await.map_err(|_| stopped())
}
/// A number as JSON keeps it: whole ones without ".0".
pub fn num(n: f64) -> Value {
    if n.is_finite() && n.fract() == 0.0 && n.abs() < 9e15 { Value::from(n as i64) } else { Value::from(n) }
}
/// text.split(/(?<=[.!?])\s+/): the sentences, as far as they can be told apart.
pub fn sentences(text: &str) -> Vec<&str> {
    let space = |c: char| c.is_whitespace() || c == '\u{feff}';
    let (mut out, mut from, mut prev) = (Vec::new(), 0, None::<char>);
    let mut it = text.char_indices().peekable();
    while let Some((i, c)) = it.next() {
        if space(c) && matches!(prev, Some('.' | '!' | '?')) {
            out.push(&text[from..i]);
            let mut end = i + c.len_utf8();
            while let Some(&(j, d)) = it.peek().filter(|(_, d)| space(*d)) {
                end = j + d.len_utf8();
                it.next();
            }
            from = end;
            prev = None;
            continue;
        }
        prev = Some(c);
    }
    out.push(&text[from..]);
    out
}
/// s.slice(0, s.lastIndexOf("\n", at) + 1): what's before the last line break at or before `at`, with it.
pub fn upto_line(s: &str, at: usize) -> &str {
    let b = js::at(s, at);
    let nl = if s.as_bytes().get(b) == Some(&b'\n') { Some(b) } else { s[..b].rfind('\n') };
    nl.map_or("", |n| &s[..n + 1])
}
/// regress's pattern used as a separator: text.split(re).
pub fn split_rx<'a>(re: &regress::Regex, text: &'a str) -> Vec<&'a str> {
    let (mut out, mut from) = (Vec::new(), 0);
    for m in re.find_iter(text) {
        let r = m.range();
        if r.is_empty() {
            continue;
        }
        out.push(&text[from..r.start]);
        from = r.end;
    }
    out.push(&text[from..]);
    out
}
