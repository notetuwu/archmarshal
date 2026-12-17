// What the person does to a loop that runs: changes its list and limits, stops it, resumes it.
use super::base::{ACTIVE, E, cut_to};
use super::begin::settings;
use super::commit::commit;
use super::drive::start;
use super::state::{note_on, place_of, save, set, tally};
use crate::base::{Map, Signal, Value, js};
use crate::runs::{run_done, stop_run};
use crate::shared::loops::{ItemBy, ItemState, LoopItem, LoopStatus};

const BUSY: &str = "Another Archmarshal on this computer is running this loop.";

/// PATCH: the person's changes to the list and the limits. The items sent are changed or added (one without an id
/// that's on the list is new, and the person's own); the others stay as they are.
pub fn change(e: &E, b: &Value) -> String {
    let wrong = e.with(|s| {
        let wrong = settings(b, &mut s.l);
        if !wrong.is_empty() {
            return wrong;
        }
        let Some(items) = b.get("items") else { return String::new() };
        let Some(items) = items.as_array().filter(|a| a.len() <= 60) else {
            return "The list is up to 60 items.".into();
        };
        for x in items {
            let text = cut_to(&x.get("text").filter(|t| js::truthy(t)).map(js::text).unwrap_or_default(), 500);
            let state = match x.get("state").and_then(Value::as_str) {
                Some("open") => Some(ItemState::Open),
                Some("done") => Some(ItemState::Done),
                Some("dropped") => Some(ItemState::Dropped),
                _ => None,
            };
            let id = x.get("id");
            let l = &mut s.l;
            let Some(at) = l.items.iter().position(|i| id.and_then(Value::as_str) == Some(i.id.as_str())) else {
                if text.is_empty() || state == Some(ItemState::Dropped) {
                    continue;
                }
                if l.items.len() >= 60 {
                    return "The list is up to 60 items.".into();
                }
                let mut k = 1;
                while l.items.iter().any(|i| i.id == format!("p{k}")) {
                    k += 1;
                }
                let state = state.unwrap_or(ItemState::Open);
                let item = LoopItem {
                    id: format!("p{k}"),
                    text,
                    state,
                    by: Some(ItemBy::Person),
                    own: Some(true),
                    evidence: None,
                };
                l.items.push(item);
                s.mine.edited = Some(true);
                continue;
            };
            let had = &mut l.items[at];
            if state == Some(ItemState::Dropped) && had.own == Some(true) {
                l.items.remove(at);
            } else {
                if (text.is_empty() || text == had.text) && state.is_none_or(|x| x == had.state) {
                    continue;
                }
                if !text.is_empty() && text != had.text {
                    had.text = text;
                    if state.is_none() && had.state == ItemState::Done {
                        had.state = ItemState::Open;
                    }
                }
                if let Some(state) = state.filter(|x| *x != had.state) {
                    had.state = state;
                    had.evidence = match state {
                        ItemState::Open => None,
                        ItemState::Done => Some("Ticked by the person.".into()),
                        ItemState::Dropped => Some("Taken off the list by the person.".into()),
                    };
                }
                had.by = Some(ItemBy::Person);
                let id = had.id.clone();
                s.mine.claims.shift_remove(&id);
            }
            s.mine.edited = Some(true);
        }
        String::new()
    });
    if !wrong.is_empty() {
        return wrong;
    }
    save(e);
    String::new()
}

/// Stop: the turn that runs is ended, what it wrote so far is committed, and the loop is "stopped".
pub async fn stop(e: &E) {
    let status = e.status();
    if !ACTIVE.contains(&status) && status != LoopStatus::Paused {
        return;
    }
    let r = e.with(|s| s.l.rounds.len().checked_sub(1).filter(|&r| s.l.rounds[r].ended_at.is_none()));
    let (was, ctrl) = e.with(|s| (s.driving, s.ctrl.clone()));
    if let Some(c) = ctrl {
        c.abort("This operation was aborted");
    }
    stop_run(&e.chat_id);
    set(e, LoopStatus::Stopped, Some("You stopped it."));
    let Some(r) = r else { return };
    if was {
        run_done(&e.chat_id, Some(&Signal::timeout(15_000))).await;
    }
    if e.with(|s| s.mine.phase.as_deref() != Some("judge"))
        && let Ok(folder) = place_of(e)
    {
        commit(e, r, &folder).await;
    }
    note_on(e, r, "stopped");
    e.with(|s| {
        s.l.rounds[r].ended_at = Some(js::now());
        s.mine.phase = None;
    });
    save(e);
}

/// Resume: a paused loop goes on; one that stopped on a limit or failed is taken up again, with more rounds and
/// minutes when it had used its own (as many as asked, else a few). Else why not.
pub fn resume(e: &E, b: &Value) -> String {
    if e.with(|s| s.l.pausing == Some(true)) {
        e.with(|s| s.l.pausing = None);
        save(e);
        return String::new();
    }
    let status = e.status();
    if ACTIVE.contains(&status) {
        return if e.with(|s| s.driving) || start(e) { String::new() } else { BUSY.into() };
    }
    if status == LoopStatus::Done && !e.with(|s| s.l.items.iter().any(|i| i.state == ItemState::Open)) {
        return "It is done: everything on its list is met. Add what's missing to the list to send it on.".into();
    }
    let mut limits = Map::new();
    for k in ["maxRounds", "maxMinutes"] {
        if let Some(v) = b.get(k) {
            limits.insert(k.into(), v.clone());
        }
    }
    let wrong = e.with(|s| settings(&Value::Object(limits), &mut s.l));
    if !wrong.is_empty() {
        return wrong;
    }
    tally(e);
    let (next, was) = e.with(|s| {
        let (l, m) = (&mut s.l, &mut s.mine);
        if l.rounds.iter().filter(|r| r.ended_at.is_some()).count() as i64 >= l.max_rounds {
            l.max_rounds = l.rounds.len() as i64 + 3;
        }
        if l.worked_minutes >= l.max_minutes {
            l.max_minutes = l.worked_minutes.ceil() + 30.0;
        }
        m.stuck = None;
        m.nudge = None;
        m.opens = Vec::new();
        m.finished = None;
        m.proof = None;
        l.likely_done = None;
        s.time_up = false;
        s.crawl = None;
        // (It says the step it goes on with; the driver, started after, says what it's really at a moment later.)
        let open = l.rounds.last().is_some_and(|r| r.ended_at.is_none());
        let phase = m.phase.as_deref();
        let next = if !l.items.iter().any(|i| i.own != Some(true)) {
            LoopStatus::Planning
        } else if open && phase == Some("check") {
            LoopStatus::Checking
        } else if open && phase == Some("judge") {
            LoopStatus::Judging
        } else {
            LoopStatus::Building
        };
        (next, (l.status, l.why.clone()))
    });
    set(e, next, None);
    if start(e) {
        return String::new();
    }
    set(e, was.0, was.1.as_deref());
    BUSY.into()
}
