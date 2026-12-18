// How a test run is told to a model (tests.rs): its state, when, how long, and the end of what it printed.
use super::common::*;
use crate::base::*;
use crate::shared::tests::{TestBy, TestRun, TestState};

/// The end of what a run printed, made readable.
pub fn end_of(run: &TestRun) -> String {
    let out = run.output.as_deref().unwrap_or("");
    let out = re!(r"\r\n?").replace_all(out, "\n");
    let out = re!(r"\x1b\[[0-9;?]*[A-Za-z]").replace_all(&out, "");
    let out = out.trim_end_matches(|c: char| c.is_whitespace() || c == '\u{FEFF}');
    let lines: Vec<&str> = out.split('\n').collect();
    let mut out = lines[lines.len().saturating_sub(40)..].join("\n");
    if js::len(&out) > 3000 {
        out = format!("…{}", js::from(&out, -3000));
    }
    if out.is_empty() { "(it printed nothing)".into() } else { out }
}
pub fn state(s: TestState) -> &'static str {
    match s {
        TestState::Running => "running",
        TestState::Passed => "passed",
        TestState::Failed => "failed",
        TestState::Timeout => "stopped: they took too long",
        TestState::Stopped => "stopped",
        TestState::Replaced => "stopped: a newer run took its place",
        TestState::Error => "couldn't run",
    }
}
pub fn by(r: &TestRun) -> &'static str {
    if r.by == TestBy::Hand { "by hand" } else { "after a chat's turn" }
}
pub fn exit(r: &TestRun) -> String {
    match r.code {
        Some(Some(c)) if r.state == TestState::Failed => format!(" (exit code {c})"),
        _ => String::new(),
    }
}
pub fn secs(ms: i64) -> String {
    js::num((ms as f64 / 100.0).round() / 10.0)
}
pub fn run_line(r: &TestRun) -> String {
    format!(
        "- {} ({}), {}: {}{}{}{}",
        when(r.started_at),
        ago(r.started_at),
        by(r),
        state(r.state),
        exit(r),
        r.ms.map(|ms| format!(", took {} s", secs(ms))).unwrap_or_default(),
        r.note.as_deref().filter(|n| !n.is_empty()).map(|n| format!(" ({n})")).unwrap_or_default()
    )
}
pub fn result_of(r: &TestRun) -> String {
    format!(
        "The tests {}{}{}.{} The end of what they printed:\n{}",
        state(r.state),
        exit(r),
        r.ms.map(|ms| format!(" after {} s", secs(ms))).unwrap_or_default(),
        r.note.as_deref().filter(|n| !n.is_empty()).map(|n| format!(" {n}")).unwrap_or_default(),
        end_of(r)
    )
}
