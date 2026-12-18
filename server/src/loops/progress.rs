// How a loop stands after a round: whether it gets nowhere, only argues about proof, or has reached a limit.
use super::base::{E, Nudge};
use super::state::tally;
use crate::base::js;
use crate::shared::loops::{ItemState, LoopRound};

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

/// After a round: whether it only argues about proof any more, and whether it gets nowhere.
pub fn after_round(e: &E, r: usize) {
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
