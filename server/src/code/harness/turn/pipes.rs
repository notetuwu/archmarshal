// The harness's output read line by line (lines.rs), and its end: the error it ended with in plain words, a session
// that isn't there any more (NoSession: run.rs starts afresh), or the turn's answer.
use super::super::models::{How, plain_error};
use super::super::processes::{Harness, NO_SESSION, last_said};
use super::life::finish;
use super::lines::line;
use super::state::Turn;
use crate::base::*;
use crate::chat::Flow;
use crate::shared::types::Part;

/// Listens to the harness of a turn until it ends.
pub async fn listen(t: Rc<Turn>, h: Harness) {
    let (code, stderr) = h
        .follow(|text| {
            if !t.settled() {
                line(&t, text);
            }
        })
        .await;
    closed(&t, code, &stderr);
}

fn closed(t: &Rc<Turn>, code: Option<i32>, stderr: &str) {
    let r = &t.r;
    let said = last_said(stderr);
    let (result, circled, no_steps) = {
        let s = t.s.borrow();
        (s.result.clone(), s.circled.clone(), s.steps.is_empty())
    };
    // (The session to go on with isn't there: said on its way out, or as the turn's result, depending on the version.)
    let errors = match &result {
        Some(res) if js::truthy(&res["is_error"]) => {
            let e = if js::truthy(&res["errors"]) { &res["errors"] } else { &res["result"] };
            if js::truthy(e) { js::json(e) } else { "\"\"".into() }
        }
        _ => String::new(),
    };
    let gone = re!(r"(?i)No conversation found|No message found with message\.uuid");
    if t.resume.is_some() && no_steps && gone.is_match(&format!("{stderr} {errors}")) {
        return finish(t, Some(Fail::kind(NO_SESSION, "No session")));
    }
    // (Stopped for going round in circles: said so, whatever the harness said of its end.)
    if !circled.is_empty() {
        return finish(t, Some(fail!("{circled}")));
    }
    let Some(result) = result else {
        let why = if !said.is_empty() {
            format!(": {said}")
        } else if t.how == How::Plan {
            ": is it signed in? Run “claude” in a terminal once.".into()
        } else {
            ".".into()
        };
        // (Node says null when it was ended by a signal.)
        let code = code.map_or("null".to_string(), |c| c.to_string());
        let msg = plain_error(&format!("Claude Code stopped without finishing ({code}){why}"), &r.found);
        return finish(t, Some(fail!("{msg}")));
    };
    // (A turn can be marked as failed though it ended with the model's answer, seen after a helper was refused in
    // plan mode: an error is one whose words aren't the answer that was already written.)
    let told = result["result"].as_str().map(js::trim).unwrap_or("").to_string();
    let answered = !told.is_empty()
        && r.parts.borrow().iter().rev().find_map(|p| match p {
            Part::Text { text } => Some(js::trim(text).ends_with(told.as_str())),
            _ => None,
        }) == Some(true);
    if js::truthy(&result["is_error"]) && !answered && !js::truthy(&result["cut"]) {
        let first = result["errors"].as_array().and_then(|e| e.first().cloned()).unwrap_or(Value::Null);
        let why = if js::truthy(&result["result"]) {
            js::text(&result["result"])
        } else if js::truthy(&first) {
            js::text(&first)
        } else if result["subtype"] == "error_max_turns" {
            "It stopped after too many steps. Say “go on” to continue.".into()
        } else {
            let sub = if js::truthy(&result["subtype"]) { js::text(&result["subtype"]) } else { "error".into() };
            format!("Claude Code stopped ({sub}).")
        };
        let msg = plain_error(&why, &r.found);
        return finish(t, Some(fail!("{msg}")));
    }
    // (Nothing was written as an answer but the result has one.)
    let any_text = r.parts.borrow().iter().any(|p| matches!(p, Part::Text { text } if !js::trim(text).is_empty()));
    if !told.is_empty() && !any_text {
        (r.grow)(Flow::Text, result["result"].as_str().unwrap_or(""));
    }
    finish(t, None);
}
