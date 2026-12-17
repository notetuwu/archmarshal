// A project's tests as the person set them, checked before they're kept (the project's PATCH).
use crate::base::*;
use crate::shared::tests::{ProjectTests, SEND_BACK_MOST, TEST_MINUTES};

/// Math.round
fn round(n: f64) -> f64 {
    (n + 0.5).floor()
}
/// Number(v) || or
fn or(v: &Value, or: f64) -> f64 {
    let n = js::number(v);
    if n.is_nan() || n == 0.0 { or } else { n }
}

/// A project's tests as the person set them, checked (the PATCH): None to switch them off, or what's wrong.
pub fn tests_of(b: &Value) -> Result<Option<ProjectTests>, String> {
    if b.is_null() {
        return Ok(None);
    }
    let Some(command) = b.as_object().and_then(|t| t.get("command")).and_then(Value::as_str) else {
        return Err("Say the test command (or null to switch the tests off).".into());
    };
    let command = js::trim(command);
    if command.is_empty() {
        return Ok(None);
    }
    if js::len(command) > 1000 || command.contains(['\0', '\r', '\n']) {
        return Err("The test command is one line of at most 1,000 characters.".into());
    }
    let send_back = round(or(&b["sendBack"], 0.0));
    let minutes = round(or(&b["minutes"], TEST_MINUTES as f64));
    if !(0.0..=SEND_BACK_MOST as f64).contains(&send_back) {
        return Err(format!("Failures go back by themselves at most {SEND_BACK_MOST} times."));
    }
    if !(1.0..=120.0).contains(&minutes) {
        return Err("The time limit is between 1 and 120 minutes.".into());
    }
    Ok(Some(ProjectTests {
        command: command.to_string(),
        after_turn: (b["afterTurn"] == Value::Bool(true)).then_some(true),
        send_back: (send_back != 0.0).then_some(send_back as i64),
        minutes: (minutes != TEST_MINUTES as f64).then_some(minutes),
    }))
}
