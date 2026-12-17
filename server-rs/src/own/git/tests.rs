// A project's tests for a chat: their command and last runs, a run now (asked first) and stopping one.
use super::common::*;
use crate::base::*;
use crate::code::tests_run::{run_tests_by_hand, stop_tests, test_runs};
use crate::own::tools::*;
use crate::own::{Kind, OwnContext};
use crate::refuse;
use crate::shared::tests::{TestBy, TestRun, TestState};

const SET_BY_PERSON: &str = "The test command is the user's alone (it runs as them): they set or change it in the project's menu → Tests. You can't, and nothing you send reaches it.";

use super::test_words::*;

fn params() -> Value {
    json!({ "type": "object", "properties": { "project": project_param() } })
}

pub fn status() -> OwnTool {
    OwnTool {
        name: "tests_status",
        label: ["Look at the tests", "Looking at the tests", "Looked at the tests"],
        about: Some(|a| text(a.get("project"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::Reads,
        description: format!(
            "A project's tests: its test command (set by the user), whether a run is going on, its last runs (passed or failed, when, how long) and the end of what the latest finished one printed. {SET_BY_PERSON}"
        ),
        parameters: params(),
        run: run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let Some(t) = p.tests.clone().filter(|t| !t.command.is_empty()) else {
                return done(format!("\"{}\" has no test command. {SET_BY_PERSON}", p.name));
            };
            let r = test_runs(&p.id);
            let last = r.runs.iter().filter(|x| x.state != TestState::Running).last();
            let mut out = vec![format!(
                "The tests of \"{}\": `{}`, in {}{}; stopped after {} minutes.",
                p.name,
                t.command,
                p.folder,
                if t.after_turn == Some(true) {
                    "; they also run by themselves after a code chat's turn that changed files"
                } else {
                    ""
                },
                js::num(t.minutes.filter(|m| *m != 0.0).unwrap_or(5.0))
            )];
            out.push(match &r.running {
                Some(g) => format!("Running now: started {} ({}).", ago(g.started_at), by(g)),
                None => "Not running now.".into(),
            });
            out.push(if r.runs.is_empty() {
                "They haven't run yet.".into()
            } else {
                let from = r.runs.len().saturating_sub(6);
                format!(
                    "The last runs, latest last:\n{}",
                    r.runs[from..].iter().map(run_line).collect::<Vec<_>>().join("\n")
                )
            });
            if let Some(l) = last {
                out.push(format!("The end of what the latest finished run printed:\n{}", end_of(l)));
            }
            out.push(SET_BY_PERSON.into());
            done(out.join("\n\n"))
        }),
    }
}

/// Waits for a run to end, for at most `ms` (or until the turn is stopped).
async fn wait_for(project: &str, id: &str, ms: i64, signal: Option<&Signal>) -> Option<TestRun> {
    let until = js::now() + ms;
    loop {
        let r = test_runs(project).runs.into_iter().find(|x| x.id == id);
        match r {
            Some(r) if r.state == TestState::Running => {}
            r => return r,
        }
        if js::now() > until || signal.is_some_and(Signal::aborted) {
            return None;
        }
        sleep(250).await;
    }
}

pub fn run_now() -> OwnTool {
    OwnTool {
        name: "tests_run",
        label: ["Run the tests", "Running the tests", "Ran the tests"],
        about: Some(|a| text(a.get("project"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: format!(
            "Runs a project's tests now, with its own test command, in its folder (the user is asked first, with the command), and answers with the result: passed or failed and the end of what they printed. When they take longer than a couple of minutes it answers that they're still running: look again later with tests_status. A run going on is stopped first. {SET_BY_PERSON}"
        ),
        parameters: json!({ "type": "object", "properties": { "project": project_param(), "folder": folder_param() } }),
        run: run(run_now_run),
    }
}

async fn run_now_run(a: Args, ctx: OwnContext) -> Res<Answer> {
    let p = project_for(a.get("project"), &ctx)?;
    let folder = folder_for(&p, a.get("folder"), &ctx)?;
    let Some(command) = p.tests.as_ref().map(|t| t.command.clone()).filter(|c| !c.is_empty()) else {
        refuse!("\"{}\" has no test command, so there's nothing to run. {SET_BY_PERSON}", p.name);
    };
    let going = test_runs(&p.id).running.is_some();
    let ask = format!(
        "Run the tests of \"{}\" now? This runs {command} in {folder}, as you{}.",
        p.name,
        if going { " (the run going on now is stopped first)" } else { "" }
    );
    Ok(Proposal::new(ask, async move {
        // (Checked again: the person was asked about this command, in this folder.)
        let now = crate::projects::read_project(&p.id);
        if now.and_then(|n| n.tests).map(|t| t.command).as_deref() != Some(command.as_str()) {
            refuse!("The test command changed since the user was asked: nothing was run. Ask again.");
        }
        let run = run_tests_by_hand(&p.id, Some(&folder)).map_err(|e| refused(e.message))?;
        let wait = if ctx.kind == Kind::Talk { 20_000 } else { 120_000 };
        match wait_for(&p.id, &run.id, wait, ctx.signal.as_ref()).await {
            None => Ok(OwnResult::text(format!(
                "The tests of \"{}\" are still running after {} seconds (`{command}`). They go on by themselves: look with tests_status later.",
                p.name,
                wait / 1000
            ))),
            Some(end) => Ok(OwnResult::text(result_of(&end))),
        }
    })
    .into())
}

pub fn stop() -> OwnTool {
    OwnTool {
        name: "tests_stop",
        label: ["Stop the tests", "Stopping the tests", "Stopped the tests"],
        about: Some(|a| text(a.get("project"), 200)),
        saying: None,
        kinds: ALL,
        risk: Risk::ChangesTheComputer,
        description: "Stops a project's tests that are running now (the user is asked first).".into(),
        parameters: params(),
        run: run(|a, ctx| async move {
            let p = project_for(a.get("project"), &ctx)?;
            let Some(going) = test_runs(&p.id).running else {
                return done(format!("The tests of \"{}\" aren't running: there's nothing to stop.", p.name));
            };
            // (Without "how long ago": the conductor asks again when the question it would ask now differs.)
            let at = chrono::DateTime::from_timestamp_millis(going.started_at)
                .map(|t| t.with_timezone(&chrono::Local).format("%H:%M:%S").to_string())
                .unwrap_or_default();
            let ask =
                format!("Stop the tests of \"{}\" that are running ({}, started at {at})?", p.name, going.command);
            Ok(Proposal::new(ask, async move {
                Ok(OwnResult::text(if stop_tests(&p.id, false) {
                    format!("Stopped the tests of \"{}\".", p.name)
                } else {
                    format!("The tests of \"{}\" had ended meanwhile.", p.name)
                }))
            })
            .into())
        }),
    }
}
