// What one start of the harness keeps while it works through a turn (once.rs): the process, what was said back and
// forth with it, its steps, and what it waits for. Every part of the turn is handed this one object. The steps
// themselves are kept where the answer keeps them (CodeRun.parts), by their ids here.
use super::super::common::CodeRun;
use super::super::models::How;
use super::super::processes::Input;
use crate::base::*;
use crate::code::Scope;
use crate::code::circles::{Circles, Nudge};
use crate::code::shown::Shown;
use crate::shared::code::CodeAllow;
use crate::shared::runs::Queued;
use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};
use tokio::sync::oneshot;

pub struct Turn {
    pub r: CodeRun,
    /// This turn's own number (to tell its entries in the maps of asking.rs from a later turn's).
    pub serial: u64,
    /// The session it goes on with (none: a fresh one).
    pub resume: Option<String>,
    /// The model got a message the person sent while it worked (run.rs).
    pub picked_up: Rc<dyn Fn(Queued)>,
    pub how: How,
    /// A Claude model (the plan's or by key); `local`: a model on this computer.
    pub first: bool,
    pub local: bool,
    pub scope: Scope,
    pub pid: u32,
    pub input: Input,
    /// The harness and all it started (base/job).
    pub job: Option<Rc<job::Job>>,
    /// Lets go of what was made for this start (the files of its settings, the app's own tools).
    pub forget: RefCell<Option<Box<dyn FnOnce()>>>,
    /// How the turn's end reaches once().
    pub done: RefCell<Option<oneshot::Sender<Res>>>,
    /// The mode it works in now (a mode change, or a plan approved, changes it).
    pub allow: Cell<CodeAllow>,
    /// A model on this computer is watched for going round in circles (code/circles), through the harness's hooks.
    pub watch: Option<Circles>,
    /// A change it makes that can be seen on a page is to be shown there before its turn ends (code/shown).
    pub shown: Option<Rc<Shown>>,
    /// In plan mode its commands are judged here, through the same hooks, before the harness's own plan mode looks at
    /// them: what only reads runs, the rest is refused with why (code/policy, judge_look). The harness's own judgement
    /// of a command it doesn't see as reading needs a safety check on Anthropic's servers: with any other model it
    /// refused every such command, so a plan couldn't even list another project's folder.
    pub plan_hooks: bool,
    /// Stopped once the turn is settled: what waits beside it ends then.
    pub over: Signal,
    pub s: RefCell<State>,
}

#[derive(Default)]
pub struct State {
    pub result: Option<Value>,
    pub settled: bool,
    /// A pause for another request to the model, with no step since: the next text starts a paragraph.
    pub gap: bool,
    pub end_timer: Option<Timer>,
    /// The steps of this run by the tool call's id, in order; when each started; what each was called with.
    pub steps: Vec<String>,
    pub began: HashMap<String, i64>,
    pub inputs: HashMap<String, Value>,
    /// The messages being streamed (their words aren't taken again whole).
    pub streamed: HashSet<String>,
    pub asked: Vec<String>,
    /// Characters streamed since the speed was last said (rate.rs).
    pub chars: usize,
    pub rate_timer: Option<Timer>,
    // Messages to the harness: each is written with an id of its own, and the harness says (by writing it back) when
    // the model gets it; until then it waits in the harness's own queue, from which it can still be taken back. The
    // first is the turn's; the others are what the person sends meanwhile. A result ends the run only when nothing
    // waits any more: otherwise the harness goes straight on with what does, and so does the answer.
    pub sent: HashMap<String, Option<Queued>>,
    pub untaken: Vec<String>,
    pub asks: HashMap<String, oneshot::Sender<Option<Value>>>,
    // Jobs it runs in the background (a command or a helper started with run_in_background), as it lists them: id and
    // what it is. While there are any, the run stays open after a turn's result, as Claude Code's own terminal does:
    // when one finishes, the harness starts a turn by itself to take it up, and its words go on in the same answer.
    // Closing the input instead ended the harness and every job with it.
    pub bg: Vec<(String, String)>,
    /// The steps of helpers that work in the background: through only when the harness says so (away.rs).
    pub away: HashSet<String>,
    /// The harness summed the session up, at this many tokens, and that isn't said in the answer yet (away.rs).
    pub summed: Option<i64>,
    pub bg_quiet: Option<Timer>,
    pub closing: bool,
    pub idle: bool,
    pub interrupted: bool,
    pub last_used: i64,
    pub counted_at: i64,
    pub counting: bool,
    pub misses: u32,
    pub again: Option<Timer>,
    /// What the model was told for going round in circles, by the tool call it was told at; and why its turn was
    /// stopped, when it was.
    pub nudged: HashMap<String, Nudge>,
    pub circled: String,
    /// What ran as a command was about to be stopped (TaskStop): what that leaves of it is ended after.
    pub ran: Vec<job::Member>,
}

impl Turn {
    pub fn settled(&self) -> bool {
        self.s.borrow().settled
    }
    /// Nothing waits any more: neither a message of ours nor a job in the background.
    pub fn nothing_waits(&self) -> bool {
        let s = self.s.borrow();
        s.idle && s.untaken.is_empty() && s.bg.is_empty()
    }
}
thread_local! {
    static SERIAL: Cell<u64> = const { Cell::new(0) };
}
pub fn next_serial() -> u64 {
    SERIAL.set(SERIAL.get() + 1);
    SERIAL.get()
}
