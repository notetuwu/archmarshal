// Build: the builder's turn of a round, an ordinary run of the chat told the goal, the list and what was found.
use super::base::{E, cut_to, stopped};
use super::command::listening;
use super::message::round_message;
use super::model::attempts;
use super::state::{doing, note_on, open_item, place_of, save, set, tally};
use super::strata_gate::{StrataWatch, is_strata, strata_gate};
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
