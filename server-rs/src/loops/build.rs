// Build: the builder's turn of a round, an ordinary run of the chat told the goal, the list and what was found.
use super::base::{E, cut_to, stopped};
use super::command::listening;
use super::model::attempts;
use super::state::{doing, note_on, open_item, place_of, save, set, tally};
use super::strata_gate::{StrataWatch, is_strata, strata_gate};
use super::tools::list_text;
use crate::base::{Fail, Res, every, go, js};
use crate::chat::{CodeAsked, TurnRequest};
use crate::projects::git;
use crate::runs::{run_done, run_state, start_run, stop_run};
use crate::shared::code::CodeAllow;
use crate::shared::loops::LoopStatus;
use crate::shared::projects::{FromChat, RunState};
use crate::shared::types::{Part, Role};
use crate::store::read_chat;
use std::cell::{Cell, RefCell};
use std::rc::Rc;

/// The round's message to the builder. Its start is the same every round (the goal, how to work); what changes comes
/// after: the list as it stands, the last checks, the judge's findings, the person's notes.
pub fn round_message(e: &E, r: usize, again: &str) -> String {
    let list = list_text(e);
    e.with(|s| {
        let (l, m) = (&s.l, &s.mine);
        let n = l.rounds[r].n;
        let left = ((l.max_minutes - l.worked_minutes + 0.5).floor()).max(1.0);
        let last = l.rounds.iter().enumerate().rev().find(|(i, x)| *i != r && x.checks.as_ref().is_some_and(|c| !c.is_empty()));
        let judged = l.rounds.iter().rev().find(|x| x.verdict.is_some());
        let checks = last.and_then(|(_, x)| x.checks.as_ref());
        let bad: Vec<_> = checks.iter().copied().flatten().filter(|c| !c.ok).collect();
        let good: Vec<_> = checks.iter().copied().flatten().filter(|c| c.ok).collect();
        let mut parts = vec![
            format!(
                "You are building this by yourself, in rounds, until it is complete. Nobody is there to answer questions. The goal:\n\n{}",
                js::trim(&l.goal)
            ),
            // (How to work in a loop is said once, in the harness's own instructions: here only what this round is about.)
            "Each round: pick the open items of the checklist below that matter most, build them properly, look at the result, and end with one or two sentences on what you did.".to_string(),
            format!(
                "Round {n} of {}, about {} minute{} of work left. The checklist:\n{list}",
                l.max_rounds,
                js::num(left),
                if left == 1.0 { "" } else { "s" }
            ),
        ];
        if !bad.is_empty() || !good.is_empty() {
            let mut said: Vec<String> = bad
                .iter()
                .map(|c| {
                    let detail = c.detail.as_deref().filter(|d| !d.is_empty());
                    format!("{} FAILED{}", c.name, detail.map_or(String::new(), |d| format!(" ({})", cut_to(d, 400))))
                })
                .collect();
            if !good.is_empty() {
                let names: Vec<&str> = good.iter().map(|c| c.name.as_str()).collect();
                said.push(format!("passed: {}", names.join(", ")));
            }
            parts.push(format!("The checks after round {}: {}", last.map_or(0, |(_, x)| x.n), said.join("; ")));
        }
        if let Some(v) = judged.and_then(|x| x.verdict.as_ref()).filter(|v| !v.missing.is_empty()) {
            let list: Vec<String> =
                v.missing.iter().take(6).enumerate().map(|(i, x)| format!("{}. {}", i + 1, cut_to(x, 320))).collect();
            parts.push(format!(
                "The judge after round {}, most important first:\n{}",
                judged.map_or(0, |x| x.n),
                list.join("\n")
            ));
        }
        if !m.says.is_empty() {
            let says: Vec<String> = m.says.iter().map(|s| format!("- {s}")).collect();
            parts.push(format!("From the person, since the last round:\n{}", says.join("\n")));
        }
        if let Some(nudge) = m.nudge.as_ref().filter(|x| x.round == n) {
            parts.push(format!(
                "IMPORTANT: {} What you were doing isn't getting anywhere, so change your approach this round: read the open items and the findings above again, find out why your last attempts changed nothing (run it, look at it, read the errors), and go at it another way. If an item can't be met at all, say exactly why with loop_note.",
                nudge.why
            ));
        }
        if !again.is_empty() {
            parts.push(format!("({again})"));
        }
        parts.join("\n\n")
    })
}

/// One try of the builder's turn: started, watched while it runs, and what it left looked at.
async fn turn(e: &E, r: usize, folder: &str, again: &str) -> Res {
    let signal = e.signal();
    let model = e.with(|s| s.mine.model.clone());
    strata_gate(e, &model).await?;
    // (A turn of the chat's own, a message the person sent it: let through first.)
    run_done(&e.chat_id, Some(&signal)).await;
    if signal.aborted() {
        return Err(stopped());
    }
    set(e, LoopStatus::Building, None);
    let n = e.round(r, |r| r.n);
    let wants =
        e.with(|s| s.l.rounds.iter().rev().find_map(|x| x.verdict.as_ref()).and_then(|v| v.missing.first().cloned()));
    let open = open_item(e);
    doing(
        e,
        &match wants {
            Some(w) if n > 1 => format!("Round {n}: building. The judge wants: {}", cut_to(&w, 140)),
            _ if !open.is_empty() => format!("Round {n}: building (open: {open})"),
            _ => format!("Round {n}: building"),
        },
    );
    let from = js::now();
    let says = e.with(|s| s.mine.says.len());
    let images = e.with(|s| if n == 1 { s.mine.images.clone().unwrap_or_default() } else { Vec::new() });
    let ask = TurnRequest {
        chat_id: Some(e.chat_id.clone()),
        text: round_message(e, r, again),
        images,
        model: model.clone(),
        tools: true,
        code: Some(CodeAsked { folder: folder.into(), allow: CodeAllow::Loop }),
        from: Some(FromChat { chat_id: String::new(), title: format!("Keep going · round {n}") }),
        ..TurnRequest::default()
    };
    start_run(ask, Vec::new()).await?;
    e.with(|s| {
        let m = &mut s.mine;
        m.says.drain(..says.min(m.says.len()));
        m.images = None;
    });
    save(e);
    let strata = is_strata(&model).then(|| Rc::new(StrataWatch::new()));
    let k = Cell::new(0u64);
    let (me, id) = (e.clone(), e.chat_id.clone());
    let watch = every(2000, move || {
        let run = run_state(&id);
        // A step wants the person's OK: the loop waits with it, and the minutes don't count.
        // (`why` is what it waits for, the step itself: the status says that it waits.)
        match run.as_ref().map(|x| x.state) {
            Some(RunState::Waiting) => {
                let doing = run.as_ref().and_then(|x| x.doing.clone()).unwrap_or_default();
                let why = re!(r"^Waiting for your OK:\s*").replace(&doing, "").into_owned();
                set(&me, LoopStatus::Waiting, Some(if why.is_empty() { "A step wants your OK." } else { &why }));
            }
            Some(RunState::Working) if me.status() == LoopStatus::Waiting => set(&me, LoopStatus::Building, None),
            _ => {}
        }
        tally(&me);
        if me.with(|s| s.l.worked_minutes >= s.l.max_minutes && !s.time_up) {
            me.with(|s| s.time_up = true);
            stop_run(&id);
        }
        k.set(k.get() + 1);
        if k.get() % 15 == 0 {
            save(&me);
        }
        if let Some(w) = strata.clone().filter(|_| k.get() % 2 == 0) {
            let me = me.clone();
            go(async move { w.look(&me, r).await });
        }
    });
    run_done(&e.chat_id, Some(&signal)).await;
    watch.stop();
    if signal.aborted() {
        return Err(stopped());
    }
    if e.status() == LoopStatus::Waiting {
        set(e, LoopStatus::Building, None);
    }
    if e.with(|s| s.time_up) {
        return Ok(());
    }
    if let Some(run) = run_state(&e.chat_id).filter(|x| x.state == RunState::Error) {
        return Err(Fail::new(run.doing.filter(|d| !d.is_empty()).unwrap_or_else(|| "the turn failed".into())));
    }
    let chat = read_chat(&e.chat_id);
    let answer =
        chat.as_ref().and_then(|c| c.messages.iter().rev().find(|x| x.role == Role::Assistant && x.at >= from - 1000));
    let said = answer.and_then(|a| a.parts.as_ref()).is_some_and(|parts| {
        parts.iter().any(|p| match p {
            Part::Text { text } => !js::trim(text).is_empty(),
            Part::Code(_) => true,
            _ => false,
        })
    });
    if !said {
        return Err(Fail::new("it returned nothing"));
    }
    Ok(())
}

/// The builder's turn of a round: an ordinary run of the chat, waited for.
pub async fn build(e: &E, r: usize) -> Res {
    let folder = place_of(e)?;
    let head = git(&folder, &["rev-parse", "HEAD"], &[], None).await.out.trim().to_string();
    e.with(|s| s.mine.head = Some(head));
    let before = listening().await;
    e.with(|s| s.ports_before = before);
    let again = RefCell::new(if e.with(|s| s.cut) {
        "The server was restarted in the middle of this round, so here it is again. What you already wrote is still in the folder: look, and go on from there.".to_string()
    } else {
        String::new()
    });
    e.with(|s| s.cut = false);
    attempts(
        e,
        "The builder's model",
        |_| {
            let again = again.borrow().clone();
            let folder = folder.clone();
            async move { turn(e, r, &folder, &again).await }
        },
        |n, why| {
            let more = if n < 3 { ", tried again" } else { "" };
            note_on(e, r, &format!("the builder's turn failed ({why}){more}"));
            *again.borrow_mut() = format!(
                "Your last turn of this round ended early ({why}). What you already wrote is still in the folder: look, and go on from there."
            );
            save(e);
        },
    )
    .await
}
