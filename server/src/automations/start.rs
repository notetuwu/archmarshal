// What starts an automation by itself: a command that worked, a chat's turn that changed files, the clock. (Changes on
// the disk: watch.rs.)
use super::kept::{add, last_run, runs_of};
use super::{run, store, watch};
use crate::base::*;
use crate::projects::read_project;
use crate::shared::automations::{
    Automation, AutomationBy, AutomationRun, AutomationStart, AutomationState, RATE_MOST, RATE_MS,
};
use crate::shared::code::{StepKind, StepStatus};
use crate::shared::types::{Chat, Part};
use chrono::{Local, NaiveTime, TimeZone};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;

/// A time of day missed by more than this (the computer slept) isn't made up for.
const LATE_MS: i64 = 60 * 60_000;

thread_local! {
    static TICKED: Cell<i64> = const { Cell::new(0) };
    static STARTS: RefCell<HashMap<String, Vec<i64>>> = RefCell::default();
}

/// Once, as the server starts.
pub fn start_automations() {
    store::arm();
    TICKED.set(js::now());
    every(20_000, || {
        let (was, now) = (TICKED.replace(js::now()), js::now());
        for (project, a) in store::armed() {
            if due(&a, last_by_time(&project, &a.id), was, now) {
                by_itself(&project, &a.id, AutomationBy::Time, vec![]);
            }
        }
        watch::look_again();
    });
}
fn last_by_time(project: &str, id: &str) -> Option<i64> {
    let all = runs_of(project);
    all.iter()
        .rev()
        .map(|r| r.borrow())
        .find(|r| r.automation == id && r.by == AutomationBy::Time)
        .map(|r| r.started_at)
}
/// Whether the clock starts it now, having last been looked at `was`; `last`: when the clock last started it.
pub fn due(a: &Automation, last: Option<i64>, was: i64, now: i64) -> bool {
    match &a.start {
        AutomationStart::Every { minutes } => now - last.unwrap_or(0).max(a.since) >= minutes * 60_000,
        AutomationStart::Daily { at } => {
            let Ok(at) = NaiveTime::parse_from_str(at, "%H:%M") else { return false };
            let today = Local.timestamp_millis_opt(now).single().map(|d| d.date_naive());
            [today, today.and_then(|d| d.pred_opt())].into_iter().flatten().any(|day| {
                let t = Local.from_local_datetime(&day.and_time(at)).earliest().map(|t| t.timestamp_millis());
                t.is_some_and(|t| t > was.max(a.since) && t <= now && now - t <= LATE_MS)
            })
        }
        _ => false,
    }
}

/// Starts one that's switched on. More often than makes sense: it's switched off, and its run says why.
pub fn by_itself(project: &str, id: &str, by: AutomationBy, led: Vec<String>) {
    let Some((p, a)) = store::find(project, id).filter(|(_, a)| a.on) else { return };
    let now = js::now();
    let often = STARTS.with_borrow_mut(|s| {
        let l = s.entry(id.to_string()).or_default();
        l.retain(|t| now - t < RATE_MS);
        l.push(now);
        l.len()
    });
    if often <= RATE_MOST {
        run::start(&p, &a, by, led);
        return;
    }
    STARTS.with_borrow_mut(|s| s.remove(id));
    let _ = store::switch(project, id, false);
    let minutes = RATE_MS / 60_000;
    let note = format!(
        "It started {often} times in {minutes} minutes, so it was switched off. It may be starting itself: check what starts it."
    );
    add(
        project,
        Rc::new(RefCell::new(AutomationRun {
            id: hex::encode(js::random(6)),
            automation: id.to_string(),
            by,
            state: AutomationState::Failed,
            started_at: now,
            ms: Some(0),
            note: Some(note),
            output: None,
        })),
    );
}

/// A chat's command worked, in `folder`. (In a copy of its own it says nothing about the project's folder.)
pub fn command_done(project: &str, folder: &str, command: &str, output: &str) {
    if in_the_project(project, folder) {
        command_worked(project, command, output, &[]);
    }
}
fn in_the_project(project: &str, folder: &str) -> bool {
    let same = |f: &str| {
        let f = files::text(files::resolve(f));
        if cfg!(windows) { f.to_lowercase() } else { f }
    };
    read_project(project).is_some_and(|p| same(&p.folder) == same(folder))
}
/// Starts what waits for this command, except the automations that led to it.
pub fn command_worked(project: &str, command: &str, output: &str, led: &[String]) {
    for (p, a) in store::armed() {
        let AutomationStart::Command { command: wanted } = &a.start else { continue };
        if p == project && !led.contains(&a.id) && ran(command, wanted, output) {
            by_itself(project, &a.id, AutomationBy::Command, led.to_vec());
        }
    }
}
/// Whether that line ran the wanted command, and it worked: "cd web && npm run build --if-present 2>&1 | tail" ran
/// "npm run build", but not "npm run". What comes after a ";" or a "|" hides whether it worked: then what it printed
/// mustn't speak of a failure.
pub fn ran(line: &str, wanted: &str, output: &str) -> bool {
    let plain = |s: &str| s.split_whitespace().collect::<Vec<_>>().join(" ");
    let wanted = plain(wanted);
    let apart = re!(r"&&|\|\||[;|&\n]");
    if apart.is_match(&wanted) {
        return plain(line).contains(&wanted);
    }
    // ("2>&1" is no two commands.)
    let line = re!(r"\d?>&\d?").replace_all(line, " ").into_owned();
    let mut from = 0;
    let mut parts: Vec<(&str, &str)> = vec![];
    for m in apart.find_iter(&line) {
        parts.push((&line[from..m.start()], m.as_str()));
        from = m.end();
    }
    parts.push((&line[from..], ""));
    let is_it = |s: &str| {
        let s = plain(s.trim_start_matches([' ', '(', '\n']));
        let s = re!(r"^(?:\w+=\S* )+").replace(&s, "").into_owned();
        s == wanted || s.strip_prefix(&wanted).is_some_and(|r| r.starts_with([' ', ')']))
    };
    let Some(at) = parts.iter().position(|(s, _)| is_it(s)) else { return false };
    // ("a || build": it ran only if a failed, which isn't known.)
    if at > 0 && parts[at - 1].1 == "||" {
        return false;
    }
    let sure = parts[at..].iter().all(|(_, then)| matches!(*then, "&&" | ""));
    sure || !re!(r"(?im)npm ERR!|npm error|ELIFECYCLE|exit(?:ed with)? (?:code|status):? [1-9]|error TS\d+|build failed|error during build|could not compile|^error[:\[]|\bFAILED\b").is_match(output)
}

/// A chat's turn ended: when it changed files in the project's folder, what waits for that starts.
pub fn after_turn(chat: &Chat, folder: &str, parts: &[Part], signal: &Signal) {
    let Some(project) = chat.project.as_deref().filter(|_| !signal.aborted()) else { return };
    let waits: Vec<_> =
        store::armed().into_iter().filter(|(p, a)| p == project && a.start == AutomationStart::Turn).collect();
    let changed = |x: &Part| matches!(x, Part::Code(s) if matches!(s.kind, StepKind::Edit | StepKind::Write) && s.status == StepStatus::Done);
    if waits.is_empty() || !parts.iter().any(changed) || !in_the_project(project, folder) {
        return;
    }
    for (_, a) in waits {
        by_itself(project, &a.id, AutomationBy::Turn, vec![]);
    }
}
