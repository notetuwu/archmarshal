// The loop itself: its driver goes round after round (build, check, judge) until it's done, stops or fails; loops that
// were under way when the server stopped are taken up again.
use super::base::{ACTIVE, E, Nudge, WORKING, cut_to, loops_dir, stopped};
use super::build::build;
use super::check::check;
use super::judge::{judge, judge_due};
use super::lock::{lock, unlock};
use super::look::look_before;
use super::plan::plan;
use super::state::{ENTRIES, entry_of, note_on, place_of, save, set, tally};
use crate::base::task::shared;
use crate::base::{Res, Signal, after, go, js};
use crate::shared::loops::{ItemState, LoopRound, LoopStatus};
use crate::store::{chat_info, chat_infos};
use futures_util::FutureExt;
use std::cell::Cell;
use std::fs;

/// Why it gets nowhere, when it does: two rounds in a row that changed nothing, or three verdicts in a row with the
/// same items still open.
pub fn stalled(e: &E) -> &'static str {
    e.with(|s| {
        let done: Vec<&LoopRound> = s.l.rounds.iter().filter(|x| x.ended_at.is_some()).collect();
        let last = &done[done.len().saturating_sub(2)..];
        let opens = &s.mine.opens[s.mine.opens.len().saturating_sub(3)..];
        if last.len() == 2 && last.iter().all(|x| x.commit.as_deref().unwrap_or("").is_empty()) {
            return "The last two rounds changed nothing.";
        }
        if opens.len() == 3 && !opens[0].is_empty() && opens.iter().all(|o| *o == opens[0]) {
            return "The judge found the same items unmet three times in a row.";
        }
        ""
    })
}

/// It is only arguing about proof: the round changed next to nothing, every check that counts passes, and for two
/// verdicts in a row the items still open were open for want of proof, not because something is wrong.
pub fn arguing(e: &E, r: usize) -> bool {
    e.with(|s| {
        let r = &s.l.rounds[r];
        let changed = r.changed.as_ref().map_or(0, |c| c.added + c.removed);
        let tiny = r.commit.as_deref().unwrap_or("").is_empty() || changed < 10;
        let failing = r.checks.iter().flatten().any(|c| !c.ok && !c.name.starts_with("look "));
        tiny && s.mine.proof.unwrap_or(0) >= 2 && !failing
    })
}

fn plural(n: f64, one: &str) -> String {
    format!("{} {one}{}", js::num(n), if n == 1.0 { "" } else { "s" })
}
/// Why no further round starts, when none does.
pub fn over(e: &E) -> String {
    let open = e.with(|s| s.l.items.iter().filter(|i| i.state == ItemState::Open).count());
    let rest = match open {
        0 => String::new(),
        1 => " 1 item is still open.".into(),
        n => format!(" {n} items are still open."),
    };
    tally(e);
    e.with(|s| {
        let l = &mut s.l;
        if s.mine.finished == Some(true) {
            l.likely_done = Some(true);
            return "It looks finished: the last rounds changed almost nothing and only gathered proof. Review it; resume if something's really missing.".into();
        }
        if let Some(stuck) = s.mine.stuck.clone().filter(|x| !x.is_empty()) {
            return stuck;
        }
        if l.rounds.len() as i64 >= l.max_rounds {
            return format!("It used its {}.{rest}", plural(l.max_rounds as f64, "round"));
        }
        if l.worked_minutes >= l.max_minutes {
            return format!("It used its {} of work.{rest}", plural(l.max_minutes, "minute"));
        }
        String::new()
    })
}

/// Pause was asked: here is where it takes effect (the driver ends; resume starts one that goes on from here).
fn pause_here(e: &E) -> Res {
    if e.with(|s| s.l.pausing.take()) != Some(true) {
        return Ok(());
    }
    set(e, LoopStatus::Paused, None);
    Err(stopped())
}

fn phase(e: &E) -> String {
    e.with(|s| s.mine.phase.clone().unwrap_or_default())
}
fn set_phase(e: &E, to: Option<&str>) {
    e.with(|s| s.mine.phase = to.map(String::from));
}

/// After a round: whether it only argues about proof any more, and whether it gets nowhere.
fn after_round(e: &E, r: usize) {
    // (A round that wasn't judged because it brought nothing new counts as one more that only argued.)
    e.with(|s| {
        let r = &s.l.rounds[r];
        let proof = s.mine.proof.unwrap_or(0);
        if r.verdict.is_none() && proof != 0 && r.commit.as_deref().unwrap_or("").is_empty() {
            s.mine.proof = Some(proof + 1);
        }
    });
    // It only argues about proof any more: it looks finished, and the person is to look.
    if arguing(e, r) {
        e.with(|s| s.mine.finished = Some(true));
    }
    // It gets nowhere: the next round is told to change its approach; when that one gets nowhere either, it stops.
    let why = stalled(e);
    e.with(|s| {
        let n = s.l.rounds[r].n;
        let m = &mut s.mine;
        if why.is_empty() {
            m.nudge = None;
        } else if m.nudge.as_ref().is_some_and(|x| x.round == n) {
            let why = why.strip_suffix('.').unwrap_or(why);
            m.stuck =
                Some(format!("It got stuck: {why}, and a round that was told to change its approach didn't help."));
        } else {
            m.nudge = Some(Nudge { round: n + 1, why: why.into() });
        }
    });
}

async fn rounds(e: &E) -> Res {
    if !e.with(|s| s.l.items.iter().any(|i| i.own != Some(true))) {
        pause_here(e)?;
        set(e, LoopStatus::Planning, None);
        plan(e).await?;
    }
    if e.with(|s| s.l.rounds.is_empty()) {
        look_before(e).await?;
    }
    loop {
        let open = e.with(|s| s.l.rounds.last().is_some_and(|r| r.ended_at.is_none()));
        let r = if !open {
            pause_here(e)?;
            let why = over(e);
            if !why.is_empty() {
                set(e, LoopStatus::Stopped, Some(&why));
                return Ok(());
            }
            place_of(e)?;
            e.with(|s| {
                let n = s.l.rounds.len();
                s.l.rounds.push(LoopRound { n: n as i64 + 1, started_at: js::now(), ..LoopRound::default() });
                s.mine.phase = Some("build".into());
                s.mine.said_done = None;
                s.time_up = false;
                n
            })
        } else {
            let r = e.with(|s| s.l.rounds.len() - 1);
            if e.with(|s| s.cut) {
                note_on(e, r, "cut off by a restart of the server, and gone on with");
            }
            r
        };
        let p = phase(e);
        if p != "check" && p != "judge" {
            pause_here(e)?;
            build(e, r).await?;
            set_phase(e, Some("check"));
            save(e);
        }
        e.with(|s| s.cut = false);
        if phase(e) == "check" {
            check(e, r).await?;
            set_phase(e, Some("judge"));
            save(e);
        }
        if judge_due(e, r) {
            pause_here(e)?;
            if judge(e, r).await? {
                e.round(r, |r| r.ended_at = Some(js::now()));
                set_phase(e, None);
                set(e, LoopStatus::Done, None);
                return Ok(());
            }
        }
        e.round(r, |r| r.ended_at = Some(js::now()));
        set_phase(e, None);
        after_round(e, r);
        save(e);
    }
}

async fn drive(e: &E) {
    let Err(err) = rounds(e).await else { return };
    if err.is("Stopped") || e.signal().aborted() {
        return;
    }
    let why = if err.is("Failed") {
        err.message
    } else {
        format!("Something went wrong in the loop itself: {}", cut_to(&err.message, 300))
    };
    set(e, LoopStatus::Failed, Some(&why));
}

/// Starts the loop's driver, unless it has one (here, or in another server on the same data). False: another has it.
pub fn start(e: &E) -> bool {
    if e.with(|s| s.driving) {
        // (One that was told to end and isn't through yet: the new one starts when it is.)
        if e.signal().aborted()
            && let Some(over) = e.with(|s| s.over.clone())
        {
            let e = e.clone();
            go(async move {
                over.await;
                if ACTIVE.contains(&e.status()) {
                    start(&e);
                }
            });
        }
        return true;
    }
    if !lock(e) {
        return false;
    }
    e.with(|s| {
        s.driving = true;
        s.ctrl = Some(Signal::new());
        if WORKING.contains(&s.l.status) {
            s.work_since = js::now();
        }
    });
    let me = e.clone();
    let over = shared(async move {
        drive(&me).await;
        tally(&me);
        me.with(|s| {
            s.work_since = 0;
            s.driving = false;
        });
        unlock(&me);
    });
    // (As a promise does: what it does before its first wait is done now, before the answer that started it.)
    let _ = over.clone().now_or_never();
    e.with(|s| s.over = Some(over));
    true
}

/// The loops that were under way when the server stopped are taken up again (once it knows its own port, which the
/// builder's tools are reached at).
fn take_up() {
    if crate::share::api_port() == 0 {
        after(500, take_up);
        return;
    }
    // (What's kept for chats that were deleted meanwhile, their pictures above all, goes.)
    if let Ok(dir) = fs::read_dir(loops_dir()) {
        for d in dir.flatten() {
            let name = d.file_name().to_string_lossy().into_owned();
            if re!(r"^[\w-]{6,40}$").is_match(&name) && chat_info(&name).is_none() {
                let _ = fs::remove_dir_all(d.path());
            }
        }
    }
    for chat in chat_infos().iter() {
        let Some(status) = chat.loop_status else { continue };
        let driving = ENTRIES.with_borrow(|m| m.get(&chat.id).cloned()).is_some_and(|e| e.with(|s| s.driving));
        if !(ACTIVE.contains(&status) || status == LoopStatus::Paused) || driving {
            continue;
        }
        let Some(e) = entry_of(&chat.id) else { continue };
        if e.status() == LoopStatus::Paused {
            continue;
        }
        e.with(|s| s.cut = s.l.rounds.last().is_some_and(|r| r.ended_at.is_none()));
        if start(&e) {
            let (status, n) = e.with(|s| (s.l.status, s.l.rounds.len()));
            println!("Keep going: “{}” is taken up again ({}, round {n}).", chat.title, status.as_str());
        }
    }
}

thread_local! {
    static TAKING_UP: Cell<bool> = const { Cell::new(false) };
}
/// Once, a moment after the server starts: the loops that were under way go on.
pub fn take_up_soon() {
    if !TAKING_UP.replace(true) {
        after(1500, take_up);
    }
}
