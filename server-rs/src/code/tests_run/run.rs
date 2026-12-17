// Running a project's tests: the person's command in a folder, as them, one run at a time per project.
use super::kept::{KEEP, Run, add, is_dir, keep};
use super::send_back::send_back;
use crate::base::proc::{kill_tree, own_group, shell};
use crate::base::*;
use crate::shared::projects::Project;
use crate::shared::tests::{TEST_MINUTES, TestBy, TestRun, TestState};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::process::Stdio;
use tokio::io::{AsyncRead, AsyncReadExt};

/// The run going on in a project: its program, its timer, and how it's being ended.
struct Live {
    run: Run,
    pid: u32,
    over: Rc<Cell<bool>>,
    end: Rc<Cell<Option<TestState>>>,
}
thread_local! {
    static LIVE: RefCell<HashMap<String, Live>> = RefCell::default();
}

/// The run going on now in a project.
pub fn running(project: &str) -> Option<Run> {
    LIVE.with_borrow(|l| l.get(project).map(|l| l.run.clone()))
}
fn kill(pid: u32, over: &Cell<bool>) {
    if pid != 0 && !over.get() {
        kill_tree(pid);
    }
}

/// Ends the run going on in a project (false: none was). `replaced`: another run takes its place.
pub fn stop_tests(project: &str, replaced: bool) -> bool {
    let Some((pid, over, end)) = LIVE.with_borrow(|l| l.get(project).map(|l| (l.pid, l.over.clone(), l.end.clone())))
    else {
        return false;
    };
    end.set(Some(if replaced { TestState::Replaced } else { TestState::Stopped }));
    kill(pid, &over);
    true
}

pub struct Start<'a> {
    pub by: TestBy,
    pub folder: &'a str,
    pub chat_id: Option<String>,
    pub answer_at: Option<i64>,
}
/// Starts the project's tests in a folder (the one going on is stopped: its place is taken).
pub fn start_tests(p: &Project, o: Start) -> Run {
    let t = p.tests.clone().unwrap_or_default();
    stop_tests(&p.id, true);
    let has_chat = o.chat_id.is_some();
    let run = Rc::new(RefCell::new(TestRun {
        id: hex::encode(js::random(6)),
        project: p.id.clone(),
        command: t.command.clone(),
        folder: o.folder.to_string(),
        by: o.by,
        chat_id: o.chat_id,
        answer_at: if has_chat { o.answer_at } else { None },
        state: TestState::Running,
        started_at: js::now(),
        output: Some(String::new()),
        ..TestRun::default()
    }));
    add(&p.id, run.clone());
    keep(&p.id);
    let failed = |note: String| {
        let mut r = run.borrow_mut();
        (r.state, r.ms, r.note) = (TestState::Error, Some(0), Some(note));
    };
    if !is_dir(o.folder) {
        failed(format!("The folder {} isn't there (any more).", o.folder));
        keep(&p.id);
        return run;
    }
    // (Its errors into the same pipe as the rest, so what it printed reads in the order it was printed. cmd.exe can't
    // group a command whose quotes hold brackets: that one is run as it is, its errors in a pipe of their own.)
    let line = if !cfg!(windows) {
        format!("{{ {}\n}} 2>&1", t.command)
    } else if t.command.contains('"') {
        t.command.clone()
    } else {
        format!("({}) 2>&1", t.command)
    };
    // As the person, in the folder, with their environment (without what only tells this server where it runs).
    let mut c = shell(&line);
    own_group(&mut c);
    c.current_dir(o.folder).envs([("CI", "1"), ("FORCE_COLOR", "0"), ("NO_COLOR", "1")]);
    for k in ["PORT", "APP_PORT", "PORTAL_DATA", "PORTAL_DIST"] {
        c.env_remove(k);
    }
    c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(false);
    let minutes = t.minutes.unwrap_or(TEST_MINUTES as f64);
    let (over, end) = (Rc::new(Cell::new(false)), Rc::new(Cell::new(None)));
    let spawned = c.spawn();
    let pid = spawned.as_ref().ok().and_then(|ch| ch.id()).unwrap_or(0);
    LIVE.with_borrow_mut(|l| {
        let me = Live { run: run.clone(), pid, over: over.clone(), end: end.clone() };
        l.insert(p.id.clone(), me)
    });
    let timer = {
        let (project, run, over, end) = (p.id.clone(), run.clone(), over.clone(), end.clone());
        after((minutes * 60_000.0) as u64, move || {
            if running(&project).is_some_and(|r| Rc::ptr_eq(&r, &run)) {
                end.set(Some(TestState::Timeout));
                kill(pid, &over);
            }
        })
    };
    let project = p.id.clone();
    let me = run.clone();
    go(async move {
        let (code, error) = match spawned {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                (None, Some("The command couldn't be started (is its program installed?).".to_string()))
            }
            Err(e) => (None, Some(e.to_string())),
            Ok(mut child) => {
                let (out, err) = (child.stdout.take(), child.stderr.take());
                tokio::join!(read(out, &me, &project), read(err, &me, &project));
                match child.wait().await {
                    Ok(s) => (s.code().map(i64::from), None),
                    Err(e) => (None, Some(e.to_string())),
                }
            }
        };
        over.set(true);
        timer.stop();
        LIVE.with_borrow_mut(|l| {
            if l.get(&project).is_some_and(|x| Rc::ptr_eq(&x.run, &me)) {
                l.remove(&project);
            }
        });
        let state = {
            let mut r = me.borrow_mut();
            r.ms = Some(js::now() - r.started_at);
            r.code = Some(code);
            r.state = end.get().unwrap_or(match (&error, code) {
                (Some(_), _) => TestState::Error,
                (None, Some(0)) => TestState::Passed,
                _ => TestState::Failed,
            });
            if error.is_some() {
                r.note = error;
            }
            if end.get() == Some(TestState::Timeout) {
                let o = r.output.get_or_insert_default();
                *o += &format!("\n\n(Stopped after {} min: they took too long.)", js::num(minutes));
            }
            (r.by, r.state)
        };
        keep(&project);
        if state.0 == TestBy::Turn && matches!(state.1, TestState::Failed | TestState::Timeout) {
            send_back(me).await;
        }
    });
    run
}

/// What it prints, added to the run's output (its end kept).
async fn read(from: Option<impl AsyncRead + Unpin>, run: &Run, project: &str) {
    let Some(mut from) = from else { return };
    let mut buf = vec![0u8; 64 << 10];
    while let Ok(n) = from.read(&mut buf).await {
        if n == 0 {
            return;
        }
        {
            let mut r = run.borrow_mut();
            let o = r.output.get_or_insert_default();
            o.push_str(&String::from_utf8_lossy(&buf[..n]));
            // (A UTF-16 length is at most the bytes': only counted when it could be over.)
            if o.len() > KEEP * 5 / 4 && js::len(o) > KEEP * 5 / 4 {
                *o = js::from(o, -(KEEP as isize)).to_string();
                r.cut = Some(true);
            }
        }
        keep(project);
    }
}
