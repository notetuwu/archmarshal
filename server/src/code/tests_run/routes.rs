// When the tests run besides by hand (a code turn's end), what Archmarshal's own tools call, and the routes.
use super::kept::{bare, runs_of};
use super::run::{Start, running, start_tests, stop_tests};
use crate::base::reply::reply;
use crate::base::*;
use crate::projects::read_project;
use crate::shared::code::{StepKind, StepStatus};
use crate::shared::projects::Project;
use crate::shared::tests::{TestBy, TestRun, TestsState};
use crate::shared::types::{Chat, Part, Role};

#[derive(Clone, Debug, Default)]
pub struct Runs {
    pub runs: Vec<TestRun>,
    pub running: Option<TestRun>,
}

/// A code turn of a project's chat ended (the harness calls this as it ends): when it changed files and the project
/// runs its tests after a turn, they run now, in the chat's folder.
pub fn after_turn(chat: &Chat, folder: &str, parts: &[Part], signal: &Signal) {
    let Some(project) = chat.project.as_deref().filter(|_| !signal.aborted()) else { return };
    let Some(p) = read_project(project) else { return };
    let Some(t) = &p.tests else { return };
    if t.command.is_empty() || t.after_turn != Some(true) {
        return;
    }
    let changed = parts.iter().any(|x| {
        matches!(x, Part::Code(s) if matches!(s.kind, StepKind::Edit | StepKind::Write) && s.status == StepStatus::Done)
    });
    if !changed {
        return;
    }
    let answer = chat.messages.iter().rev().find(|m| m.role == Role::Assistant).map(|m| m.at);
    let start = Start { by: TestBy::Turn, folder, chat_id: Some(chat.id.clone()), answer_at: answer };
    start_tests(&p, start);
}

// ---- For Archmarshal's own tools (own/git) ---------------------------------------------------------------------------
// They read the runs, start one by hand (after the person said yes to the command, shown to them) and stop one. The
// command is still only the project's own, read from its file here: nothing they're called with reaches it.

/// The project's runs kept (the latest last, with their output's end), and the one going on now.
pub fn test_runs(project: &str) -> Runs {
    Runs {
        runs: runs_of(project).iter().map(|r| r.borrow().clone()).collect(),
        running: running(project).map(|r| r.borrow().clone()),
    }
}
/// A run by hand of the project's own command, in its folder (or the folder of one of its chats, `folder`).
pub fn run_tests_by_hand(project: &str, folder: Option<&str>) -> Res<TestRun> {
    let Some(p) = read_project(project).filter(|p| p.tests.as_ref().is_some_and(|t| !t.command.is_empty())) else {
        bail!("This project has no test command.");
    };
    let folder = folder.filter(|f| !f.is_empty()).unwrap_or(&p.folder).to_string();
    let run = start_tests(&p, Start { by: TestBy::Hand, folder: &folder, chat_id: None, answer_at: None });
    Ok(run.borrow().clone())
}

// ---- The routes (/api/projects/:id/tests…, from projects) -------------------------------------------------------------

/// /api/projects/:id/tests… (`rest`: what follows the id).
pub async fn handle_tests(req: &Rc<Req>, p: &Project, rest: &[String]) -> Handled {
    let list = runs_of(&p.id);
    let method = req.method();
    match (rest, method) {
        ([], "GET") => {
            let chat = req.q("chat");
            let runs = if chat.is_empty() {
                vec![]
            } else {
                list.iter().filter(|r| r.borrow().chat_id.as_deref() == Some(chat.as_str())).map(bare).collect()
            };
            let state = TestsState { running: running(&p.id).map(|r| bare(&r)), last: list.last().map(bare), runs };
            reply(200, &state)
        }
        ([], "POST") => {
            if p.tests.as_ref().is_none_or(|t| t.command.is_empty()) {
                let error = "This project has no test command. Set one first (the project's menu → Tests).";
                return reply(400, &json!({ "error": error }));
            }
            let run = start_tests(p, Start { by: TestBy::Hand, folder: &p.folder, chat_id: None, answer_at: None });
            reply(200, &bare(&run))
        }
        ([stop], "POST") if stop == "stop" => reply(200, &json!({ "ok": stop_tests(&p.id, false) })),
        ([id], "GET") => match list.iter().find(|r| r.borrow().id == *id) {
            Some(run) => reply(200, &*run.borrow()),
            None => reply(404, &json!({ "error": "That run isn't kept any more." })),
        },
        _ => Ok(None),
    }
}
