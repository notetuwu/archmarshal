// One start of the harness for a turn (run.rs): started (launch.rs), told the person's message, and followed until
// it's through: what it writes (lines.rs, pipes.rs), its questions (ask.rs), its hooks (hooks.rs).
use super::super::asking::{ASKERS, MODES, answer, key_of};
use super::super::common::CodeRun;
use super::super::first_message::{earlier, folder_map};
use super::super::prompts::attended_local;
use super::super::prompts_text::{RESEARCH, swarm};
use super::launch::launch;
use super::life::{end, finish, remode};
use super::pipes::listen;
use super::rate::start_rate;
use super::state::{State, Turn, next_serial};
use super::steps::ask_own;
use super::talk::{control, pictures, say};
use crate::base::*;
use crate::code::asks_swarm;
use crate::code::circles::circles;
use crate::code::mcp::NamedPicture;
use crate::shared::code::CodeAllow;
use crate::shared::runs::Queued;
use crate::shared::types::ModelRole;
use std::cell::{Cell, RefCell};
use tokio::sync::oneshot;

/// One start of the harness: through when it's through with the turn.
pub async fn once(r: &CodeRun, bin: &str, resume: Option<String>, picked_up: Rc<dyn Fn(Queued)>) -> Res {
    let turn: Rc<RefCell<std::rc::Weak<Turn>>> = Rc::default();
    // (The browser's pictures, for a model that isn't given them with the tool's answer: see launch.rs.)
    let on_picture: Rc<dyn Fn(NamedPicture)> = {
        let turn = turn.clone();
        Rc::new(move |p: NamedPicture| {
            let Some(t) = turn.borrow().upgrade() else { return };
            if t.s.borrow().closing || t.settled() {
                return;
            }
            let text = format!(
                "(From the app, not from the person: this is the picture browser_screenshot just took, {}. Look at it and go on with what you were doing.)",
                p.name
            );
            say(
                &t,
                vec![
                    json!({ "type": "image", "source": { "type": "base64", "media_type": p.kind, "data": p.data } }),
                    json!({ "type": "text", "text": text }),
                ],
                None,
            );
        })
    };
    let started = launch(r, bin, resume.as_deref(), on_picture)?;
    let local = started.local;
    let (tx, rx) = oneshot::channel();
    let chat_id = r.chat.borrow().id.clone();
    let watch = local.then(|| circles(Some(&r.text), attended_local(&r.chat.borrow(), r.allow, local)));
    let t = Rc::new(Turn {
        r: r.clone(),
        serial: next_serial(),
        resume: resume.clone(),
        picked_up,
        how: started.how,
        first: started.first,
        local,
        scope: started.scope,
        pid: started.harness.pid,
        input: started.harness.input.clone(),
        forget: RefCell::new(Some(started.forget)),
        done: RefCell::new(Some(tx)),
        allow: Cell::new(r.allow),
        watch,
        plan_hooks: r.allow == CodeAllow::Plan,
        over: Signal::new(),
        s: RefCell::new(State::default()),
    });
    *turn.borrow_mut() = Rc::downgrade(&t);
    t.s.borrow_mut().rate_timer = Some(start_rate(&t));
    let weak = Rc::downgrade(&t);
    let remode_fn: Rc<dyn Fn(CodeAllow)> = Rc::new(move |a| {
        if let Some(t) = weak.upgrade() {
            remode(&t, a);
        }
    });
    MODES.with_borrow_mut(|m| m.insert(chat_id.clone(), (t.serial, remode_fn)));
    let weak = Rc::downgrade(&t);
    let ask_fn: super::super::asking::AskOwn = Rc::new(move |name, use_id, question| {
        let weak = weak.clone();
        Box::pin(async move {
            match weak.upgrade() {
                Some(t) => ask_own(t, name, use_id, question).await,
                None => None,
            }
        })
    });
    ASKERS.with_borrow_mut(|m| m.insert(chat_id.clone(), (t.serial, ask_fn)));
    if let Some(inbox) = &r.inbox {
        open_inbox(&t, inbox);
    }
    // (Stopped: the harness is ended, with all it started.)
    {
        let t = t.clone();
        go(async move {
            tokio::select! {
                () = t.r.signal.wait() => {
                    proc::kill_tree(t.pid);
                    finish(&t, Some(fail!("Cancelled")));
                }
                () = t.over.wait() => {}
            }
        });
    }
    go(listen(t.clone(), started.harness));
    if !r.signal.aborted() {
        begin(&t, resume.is_none(), local);
    }
    let out = rx.await.unwrap_or_else(|_| Err(fail!("Cancelled")));
    drop(t);
    out
}

/// What the person sends while it works goes to the harness as it comes.
fn open_inbox(t: &Rc<Turn>, inbox: &Rc<crate::runs::Inbox>) {
    let (w1, w2, w3) = (Rc::downgrade(t), Rc::downgrade(t), Rc::downgrade(t));
    inbox.open(
        Rc::new(move |q: &Queued| {
            let Some(t) = w1.upgrade() else { return false };
            if t.s.borrow().closing || t.settled() {
                return false;
            }
            let mut content = pictures(q.images.as_deref());
            content.push(json!({ "type": "text", "text": q.text }));
            say(&t, content, Some(q.clone()));
            true
        }),
        Rc::new(move |id: String| {
            let w = w2.clone();
            Box::pin(async move {
                let Some(t) = w.upgrade() else { return false };
                let uuid = {
                    let s = t.s.borrow();
                    s.untaken
                        .iter()
                        .find(|u| s.sent.get(*u).is_some_and(|q| q.as_ref().is_some_and(|q| q.id == id)))
                        .cloned()
                };
                let Some(uuid) = uuid else { return false };
                let said = control(&t, json!({ "subtype": "cancel_async_message", "message_uuid": uuid }), 5000).await;
                if said.as_ref().is_none_or(|s| s["cancelled"] != Value::Bool(true))
                    || !t.s.borrow().untaken.contains(&uuid)
                {
                    return false;
                }
                t.s.borrow_mut().untaken.retain(|u| *u != uuid);
                // (It was all that kept the run open.)
                if t.nothing_waits() {
                    end(&t);
                }
                true
            })
        }),
        Rc::new(move || {
            // "Send now": what the model is writing or running is cut off (the harness's own interrupt, which leaves
            // its session whole), and it goes on with what waits. A step that was asking is no longer asked.
            let Some(t) = w3.upgrade() else { return };
            let asked = {
                let mut s = t.s.borrow_mut();
                s.interrupted = true;
                s.asked.clone()
            };
            let chat_id = t.r.chat.borrow().id.clone();
            for id in asked {
                answer(&key_of(&chat_id, &id), None);
            }
            go(async move { control(&t, json!({ "subtype": "interrupt" }), 5000).await });
        }),
    );
}

/// The message: the person's words (after what was said before, for a session that starts fresh), and their pictures.
fn begin(t: &Rc<Turn>, no_session: bool, local: bool) {
    let r = &t.r;
    let images = {
        let chat = r.chat.borrow();
        chat.history.last().filter(|m| m.role == ModelRole::User).and_then(|m| m.images.clone()).unwrap_or_default()
    };
    // (A model on this computer, in a session that starts: the folder's files go before it, folder_map.)
    let fresh = no_session && !re!(r"^/[\w:.-]+(\s|$)").is_match(&r.text);
    let t = t.clone();
    go(async move {
        let r = &t.r;
        let map = if fresh && local { folder_map(&r.folder).await } else { String::new() };
        let before = if fresh { earlier(&r.chat.borrow()) } else { String::new() };
        let research = if r.research.is_some() { RESEARCH } else { "" };
        let many = if r.allow != CodeAllow::Plan && asks_swarm(&r.text) {
            swarm(local, crate::store::read_settings().ai.local_helpers)
        } else {
            String::new()
        };
        let mut content = pictures(Some(&images));
        content.push(json!({ "type": "text", "text": format!("{map}{before}{}{research}{many}", r.text) }));
        // (A model on this computer: the hooks that watch it are set up first, as the editor extensions set theirs
        // up. A harness that doesn't answer gets the message all the same, unwatched.)
        let hooks = if t.watch.is_some() {
            let all = json!([{ "matcher": "*", "hookCallbackIds": ["circles"] }]);
            Some(json!({ "PreToolUse": all, "PostToolUse": all, "PostToolUseFailure": all }))
        } else if t.plan_hooks {
            // (Another model in plan mode: only its commands are looked at.)
            Some(json!({ "PreToolUse": [{ "matcher": "Bash|PowerShell", "hookCallbackIds": ["plan"] }] }))
        } else {
            None
        };
        if let Some(hooks) = hooks {
            control(&t, json!({ "subtype": "initialize", "hooks": hooks }), 15_000).await;
            if t.settled() {
                return;
            }
        }
        say(&t, content, None);
    });
}
