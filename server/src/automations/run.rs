// A run of an automation: its steps one after another, until one fails. One run at a time of each; what starts it
// again meanwhile lets it run once more afterwards.
use super::kept::{Run, add, keep, print};
use super::{place, program, start, store};
use crate::base::*;
use crate::shared::automations::{
    Automation, AutomationBy, AutomationRun, AutomationState, AutomationStep, RUN_MINUTES,
};
use crate::shared::projects::Project;
use std::cell::RefCell;
use std::collections::HashMap;

struct Live {
    run: Run,
    signal: Signal,
    /// Started again meanwhile: by what, and the automations that led to it.
    again: Option<(AutomationBy, Vec<String>)>,
}
thread_local! {
    static LIVE: RefCell<HashMap<String, Live>> = RefCell::default();
    /// Until when what happens where an automation works is its own doing.
    static SETTLING: RefCell<HashMap<String, i64>> = RefCell::default();
}

/// Whether it runs now, or did a moment ago.
pub fn at_work(id: &str) -> bool {
    LIVE.with_borrow(|l| l.contains_key(id)) || SETTLING.with_borrow(|s| s.get(id).is_some_and(|t| *t > js::now()))
}
/// Ends its run (false: it isn't running).
pub fn stop(id: &str) -> bool {
    let signal = LIVE.with_borrow_mut(|l| {
        l.get_mut(id).map(|l| {
            l.again = None;
            l.signal.clone()
        })
    });
    signal.inspect(|s| s.abort("Stopped.")).is_some()
}

/// A run by hand (one going on: that one).
pub fn run_now(project: &str, id: &str) -> Res<AutomationRun> {
    let Some((p, a)) = store::find(project, id) else {
        return Err(fail!(404; "That automation isn't there (anymore)."));
    };
    Ok(start(&p, &a, AutomationBy::Hand, vec![]).borrow().clone())
}

/// Starts it. `led`: the automations whose commands led here, which its own commands don't start again.
pub fn start(p: &Project, a: &Automation, by: AutomationBy, led: Vec<String>) -> Run {
    let going = LIVE.with_borrow_mut(|l| {
        let l = l.get_mut(&a.id)?;
        if by != AutomationBy::Hand {
            l.again = Some((by, led.clone()));
        }
        Some(l.run.clone())
    });
    if let Some(r) = going {
        return r;
    }
    let run = Rc::new(RefCell::new(AutomationRun {
        id: hex::encode(js::random(6)),
        automation: a.id.clone(),
        by,
        started_at: js::now(),
        output: Some(String::new()),
        ..AutomationRun::default()
    }));
    add(&p.id, run.clone());
    let signal = Signal::new();
    let live = Live { run: run.clone(), signal: signal.clone(), again: None };
    LIVE.with_borrow_mut(|l| l.insert(a.id.clone(), live));
    let (p, a, me) = (p.clone(), a.clone(), run.clone());
    go(async move {
        let clock = {
            let s = signal.clone();
            after(RUN_MINUTES * 60_000, move || s.abort_with(Fail::kind("TimeoutError", "It took too long.")))
        };
        let led: Vec<String> = led.into_iter().chain([a.id.clone()]).collect();
        // (A panic in a step ends the run, not what waits for it.)
        let work = {
            let (p, a, me, signal, led) = (p.clone(), a.clone(), me.clone(), signal.clone(), led);
            go(async move { steps(&p, &a, &me, &signal, &led).await })
        };
        let end = work.await.map_err(|e| fail!("{e}")).and_then(|r| r).and_then(|r| r);
        clock.stop();
        {
            let mut r = me.borrow_mut();
            r.ms = Some(js::now() - r.started_at);
            r.state = match &end {
                Ok(()) => AutomationState::Done,
                Err(e) if e.is("TimeoutError") => AutomationState::Timeout,
                Err(e) if e.is("AbortError") => AutomationState::Stopped,
                Err(_) => AutomationState::Failed,
            };
            r.note = end.err().map(|e| e.message);
        }
        keep(&p.id);
        SETTLING.with_borrow_mut(|s| s.insert(a.id.clone(), js::now() + 4000));
        let live = LIVE.with_borrow_mut(|l| l.remove(&a.id));
        if let Some((by, led)) = live.and_then(|l| l.again) {
            start::by_itself(&p.id, &a.id, by, led);
        }
    });
    run
}

async fn steps(p: &Project, a: &Automation, run: &Run, signal: &Signal, led: &[String]) -> Res {
    if !std::fs::metadata(&p.folder).is_ok_and(|m| m.is_dir()) {
        bail!("The folder {} isn't there (any more).", p.folder);
    }
    let of = program::Of { project: &p.id, folder: &p.folder, run, signal };
    for (i, s) in a.steps.iter().enumerate() {
        signal.check()?;
        let fresh = run.borrow().output.as_deref().is_none_or(|o| o.is_empty() || o.ends_with('\n'));
        print(&p.id, run, &format!("{}> {}\n", if fresh { "" } else { "\n" }, s.words()));
        let done = match s {
            AutomationStep::Run { command } => program::command(&of, command).await,
            AutomationStep::Script { lang, text } => program::script(&of, *lang, text).await,
            s => match place::work(s, &p.folder).await {
                Some(Ok(said)) => {
                    print(&p.id, run, &format!("{said}\n"));
                    Ok(())
                }
                Some(Err(e)) => Err(e),
                None => Ok(()),
            },
        };
        if let Err(mut e) = done {
            if a.steps.len() > 1 && !e.is("AbortError") && !e.is("TimeoutError") {
                e.message = format!("Step {}: {}", i + 1, e.message);
            }
            return Err(e);
        }
        if let AutomationStep::Run { command } = s {
            start::command_worked(&p.id, command, "", led);
        }
    }
    Ok(())
}
