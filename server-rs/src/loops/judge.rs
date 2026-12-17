// Judge: a fresh call that sees only the goal, the list, the checks, the diff and the pictures, never the builder's
// conversation; its verdict sets the list.
use super::base::{E, cut_to};
use super::judge_input::{JudgeInput, judge_input};
use super::model::{ask, attempts, json_in};
use super::state::{doing, note_on, place_of, save, set};
use super::strata_gate::strata_gate;
use crate::base::{Res, js};
use crate::shared::loops::{ItemBy, ItemState, LoopCheck, LoopStatus, Verdict};
use crate::shared::types::{ModelMessage, ModelRole};
use serde_json::Value;
use std::cell::Cell;
use std::collections::HashMap;

use super::judge_prompt::JUDGE;

/// A judge's reason that is about proof, not about the work: nothing is said to be wrong, only not shown.
fn proof(text: &str) -> bool {
    re!(r"(?i)\b(no|without|lacks?|missing|needs?|requires?|provide|insufficient) (direct |visual |concrete |further |more |any )*(evidence|proof|screenshot|picture|demonstration|verification|confirmation)|\bnot (been |yet |be )*(shown|demonstrated|verified|confirmed|captured|proven|visible|evidenced|seen)|\b(can'?t|cannot|could not|couldn'?t|unable to) (be )?(see|seen|confirm|confirmed|verify|verified|tell|determine|determined)|\bunverified|\bunconfirmed|\b(isn'?t|wasn'?t|aren'?t|weren'?t|is not|was not) (shown|demonstrated|captured|verified|visible|confirmed)|\bwould (show|confirm|prove)|\bno (screenshot|picture|test|run) (shows|showing|confirms|demonstrates|of)|\btruncated|\bcut off in the diff").is_match(text)
}

/// Whether the judge looks after this round.
pub fn judge_due(e: &E, r: usize) -> bool {
    e.with(|s| {
        let (l, m) = (&s.l, &s.mine);
        if s.time_up {
            return false;
        }
        // (Nothing new since it last looked, neither work nor a look at it in the browser nor a change to the list: it
        // would only say the same again.)
        if let Some(at) = l.rounds.iter().rposition(|x| x.verdict.is_some())
            && m.edited != Some(true)
            && m.looked != Some(true)
            && !l.rounds[at + 1..].iter().any(|x| !x.commit.as_deref().unwrap_or("").is_empty())
        {
            return false;
        }
        let n = l.rounds[r].n;
        let claimed = l.items.iter().filter(|i| i.state == ItemState::Open).all(|i| m.claims.get(&i.id) == Some(&true));
        n % l.judge_every.max(1) == 0
            || !m.said_done.as_deref().unwrap_or("").is_empty()
            || claimed
            || n >= l.max_rounds
            || m.nudge.as_ref().is_some_and(|x| x.round == n)
    })
}

/// One model's answer, read: None when it couldn't be.
async fn said(e: &E, r: usize, input: &JudgeInput, model: &str, first: &str) -> Res<Option<Value>> {
    let bare = Cell::new(false);
    attempts(
        e,
        "The judge's model",
        |n| {
            let bare = &bare;
            async move {
                strata_gate(e, model).await?;
                set(e, LoopStatus::Judging, None);
                let k = input.images.len();
                let shown = if k > 0 { format!("{k} screenshot{}, ", if k == 1 { "" } else { "s" }) } else { String::new() };
                let who = if model == first { "the judge" } else { "the judge of the final verdict" };
                let rn = e.round(r, |r| r.n);
                doing(e, &format!("Round {rn}: {who} is looking at {shown}the checks and the changes"));
                // (A model that can't read pictures refuses the request: asked again without them.)
                if n == 2 {
                    bare.set(true);
                }
                let pictures = if bare.get() { Vec::new() } else { input.images.clone() };
                let (mut more, mut out, mut looked) = (String::new(), Value::Null, false);
                // (An answer that can't be read is asked for once more; so is one that wants to read files first, with
                // them.)
                for _ in 0..3 {
                    let text = if pictures.is_empty() {
                        re!(r"\d+ screenshots? (is|are) attached[^\n]*")
                            .replace(&input.text, "No screenshots could be shown to you.")
                            .into_owned()
                    } else {
                        input.text.clone()
                    } + &more;
                    let messages = vec![
                        ModelMessage { role: ModelRole::System, content: JUDGE.into(), ..ModelMessage::default() },
                        ModelMessage {
                            role: ModelRole::User,
                            content: text,
                            images: (!pictures.is_empty()).then(|| pictures.clone()),
                            ..ModelMessage::default()
                        },
                    ];
                    out = json_in(&ask(e, model, messages, 15).await?);
                    let look = out.get("look").filter(|l| l.as_array().is_some_and(|a| !a.is_empty()));
                    let files = match look {
                        Some(l) if !looked => input.files(l),
                        _ => String::new(),
                    };
                    if !files.is_empty() {
                        looked = true;
                        more = format!(
                            "\n\nThe files you asked to read, as they are now (this is your last look: answer without \"look\"):\n\n{files}"
                        );
                        continue;
                    }
                    if out.get("items").is_some_and(Value::is_array) {
                        return Ok(Some(out));
                    }
                }
                Ok(out.get("items").is_some_and(Value::is_array).then_some(out))
            }
        },
        |_, _| {},
    )
    .await
}

/// A verdict, put on the list. None: its answer couldn't be read.
async fn verdict_of(e: &E, r: usize, input: &JudgeInput, model: &str, first: &str) -> Res<Option<bool>> {
    let Some(said) = said(e, r, input, model, first).await? else { return Ok(None) };
    let mut by: HashMap<String, &Value> = HashMap::new();
    for x in said["items"].as_array().into_iter().flatten() {
        if let Some(id) = x.get("id").and_then(Value::as_str) {
            by.insert(js::trim(id).to_string(), x);
        }
    }
    let done = e.with(|s| {
        let round = &s.l.rounds[r];
        // (What's measured of a page's looks is for the judge to weigh: alone it doesn't keep the work from being done.)
        let failing: Vec<LoopCheck> =
            round.checks.iter().flatten().filter(|c| !c.ok && !c.name.starts_with("look ")).cloned().collect();
        // (Whether this round changed the work at all: without that, nothing that was met can have broken.)
        let touched = !round.commit.as_deref().unwrap_or("").is_empty()
            && round.changed.as_ref().map_or(0, |c| c.added + c.removed) > 0;
        for item in s.l.items.iter_mut() {
            // (Not the judge's: what the person ticked or dropped, and what a check shows.)
            let ticked = item.state == ItemState::Done && matches!(item.by, Some(ItemBy::Person | ItemBy::Check));
            if item.state == ItemState::Dropped || ticked {
                continue;
            }
            let Some(v) = by.get(&item.id) else { continue };
            let said_done = v.get("done") == Some(&Value::Bool(true));
            let mut evidence =
                cut_to(&v.get("evidence").filter(|x| js::truthy(x)).map(js::text).unwrap_or_default(), 400);
            // What the judge once found met stays met, unless a check fails now, or this round changed the work and
            // the judge names what broke. "It isn't shown again" un-ticks nothing.
            if item.state == ItemState::Done && item.by == Some(ItemBy::Judge) && !(said_done && !evidence.is_empty()) {
                let broken = cut_to(v.get("broken").and_then(Value::as_str).unwrap_or(""), 400);
                if failing.is_empty() && !(touched && !broken.is_empty() && !proof(&broken)) {
                    continue;
                }
                if !broken.is_empty() {
                    evidence = broken;
                }
            }
            item.state = if said_done && !evidence.is_empty() { ItemState::Done } else { ItemState::Open };
            item.evidence =
                Some(if evidence.is_empty() { "The judge gave nothing that shows it.".into() } else { evidence });
            item.by = Some(ItemBy::Judge);
            if item.state == ItemState::Open {
                s.mine.claims.shift_remove(&item.id);
            }
        }
        let open: Vec<_> = s.l.items.iter().filter(|i| i.state == ItemState::Open).collect();
        let done = open.is_empty() && failing.is_empty();
        let mut missing: Vec<String> = Vec::new();
        if !done {
            for c in &failing {
                missing.push(format!(
                    "The check “{}” fails: {}",
                    c.name,
                    cut_to(c.detail.as_deref().unwrap_or(""), 200)
                ));
            }
            // (Without what it says of items that are met and stay so.)
            for x in said.get("missing").and_then(Value::as_array).into_iter().flatten() {
                let x = cut_to(&if js::truthy(x) { js::text(x) } else { String::new() }, 400);
                let ids: Vec<&str> = re!(r"\b[ip]\d+\b")
                    .find_iter(&x)
                    .map(|m| m.as_str())
                    .filter(|id| s.l.items.iter().any(|i| i.id == *id))
                    .collect();
                let open_one =
                    |id: &&str| s.l.items.iter().find(|i| i.id == *id).is_some_and(|i| i.state == ItemState::Open);
                if !x.is_empty() && (ids.is_empty() || ids.iter().any(open_one)) {
                    missing.push(x);
                }
            }
            missing.truncate(10);
            // (It named nothing, though items are open: they are what's missing.)
            if missing.len() == failing.len() {
                for i in open.iter().take(8) {
                    let ev = i.evidence.as_deref().filter(|x| !x.is_empty());
                    missing.push(format!("{}{}", i.text, ev.map_or(String::new(), |x| format!(" ({x})"))));
                }
            }
        }
        s.l.rounds[r].verdict = Some(Verdict { by: model.into(), done, missing, at: js::now() });
        done
    });
    save(e);
    Ok(Some(done))
}

/// The judge looks. True: everything on the list is met (and, when another model gives the final verdict, it agrees).
pub async fn judge(e: &E, r: usize) -> Res<bool> {
    let folder = place_of(e)?;
    let input = judge_input(e, r, &folder).await;
    let (first, last) = e.with(|s| {
        let first = if s.l.judge.is_empty() { s.mine.model.clone() } else { s.l.judge.clone() };
        (first, s.l.final_judge.clone())
    });
    let mut done = verdict_of(e, r, &input, &first, &first).await?;
    // Everything met, says the round's judge: the model for the final verdict looks at the same before it's "done".
    if done == Some(true) && !last.is_empty() && last != first {
        match verdict_of(e, r, &input, &last, &first).await? {
            None => note_on(e, r, "the final judge's answer couldn't be read: the round's judge stands"),
            later => done = later,
        }
    }
    let Some(done) = done else {
        note_on(e, r, "the judge's answer couldn't be read");
        return Ok(false);
    };
    e.with(|s| {
        let failing = s.l.rounds[r].checks.iter().flatten().any(|c| !c.ok && !c.name.starts_with("look "));
        let open: Vec<_> = s.l.items.iter().filter(|i| i.state == ItemState::Open).collect();
        let mut ids: Vec<&str> = open.iter().map(|i| i.id.as_str()).collect();
        ids.sort();
        let m = &mut s.mine;
        m.opens.push(ids.join(" "));
        let extra = m.opens.len().saturating_sub(6);
        m.opens.drain(..extra);
        // (Open only for want of proof, nothing said to be wrong: counted, see `arguing`.)
        let only_proof =
            !open.is_empty() && !failing && open.iter().all(|i| proof(i.evidence.as_deref().unwrap_or("")));
        m.proof = Some(if only_proof { m.proof.unwrap_or(0) + 1 } else { 0 });
        m.edited = None;
        m.looked = None;
    });
    Ok(done)
}
