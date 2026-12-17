// Asking the model one round of a turn, with the trail saying what keeps it: loading on another computer, or Strata busy.
use super::Turn;
use super::ahead::ahead_is_reading;
use super::prompt::{LOADING_AFTER_MS, talk_level};
use crate::ai::{Answer, Ask, Found, ToolDef, ask_model};
use crate::base::*;
use crate::chat::{Flow, Parts, Say};
use crate::shared::network::ModelPlace;
use crate::shared::types::{ChatEvent, ModelMessage, Part, ToolPart, ToolStatus};
use crate::store::read_settings;
use std::cell::{Cell, RefCell};

/// n.toString(36)
pub fn base36(mut n: u64) -> String {
    let mut s = Vec::new();
    loop {
        s.push(b"0123456789abcdefghijklmnopqrstuvwxyz"[(n % 36) as usize]);
        n /= 36;
        if n == 0 {
            break;
        }
    }
    s.reverse();
    String::from_utf8(s).unwrap_or_default()
}

/// What Strata says it's at, or None.
pub async fn strata_news(ms: u64) -> Option<Value> {
    let url = format!("{}/metrics", read_settings().ai.strata_url);
    let work = async { client::http().get(url).send().await.ok()?.json::<Value>().await.ok() };
    tokio::time::timeout(std::time::Duration::from_millis(ms), work).await.ok().flatten()
}

/// The trail of one round: the loading step, and what Strata is at.
struct Trail {
    found: Found,
    signal: Signal,
    send: Say,
    save: Rc<dyn Fn()>,
    parts: Parts,
    since: i64,
    quiet: Cell<bool>,
    said: RefCell<String>,
    loading: RefCell<Option<String>>,
    timer: RefCell<Option<Timer>>,
    watch: RefCell<Option<tokio::task::AbortHandle>>,
    ok: Cell<bool>,
}
impl Trail {
    fn tell(&self, doing: &str) {
        if *self.said.borrow() != doing {
            *self.said.borrow_mut() = doing.to_string();
            (self.send)(ChatEvent::Rate { tok_s: 0.0, doing: Some(doing.to_string()), slow: None });
        }
    }
    fn hush(&self) {
        if let Some(t) = self.timer.take() {
            t.stop();
        }
        if !self.quiet.get() {
            self.quiet.set(true);
            if let Some(w) = self.watch.take() {
                w.abort();
            }
            self.tell("");
        }
    }
    /// The loading step, changed; it's sent as it is then.
    fn step(&self, change: impl FnOnce(&mut ToolPart)) -> Option<ToolPart> {
        let id = self.loading.borrow().clone()?;
        let mut parts = self.parts.borrow_mut();
        let p = parts.iter_mut().find_map(|p| match p {
            Part::Tool(p) if p.id == id => Some(p),
            _ => None,
        })?;
        if p.status != ToolStatus::Running {
            return None;
        }
        change(p);
        Some(p.clone())
    }
    fn loaded(&self) {
        self.hush();
        let (name, since) = (self.found.provider.name.clone(), self.since);
        let done = self.step(|p| {
            p.status = ToolStatus::Done;
            p.label = format!("Loaded the model on {name} ({} s)", ((js::now() - since) as f64 / 1000.0).round());
        });
        if let Some(p) = done {
            (self.send)(ChatEvent::Tool { part: p });
            (self.save)();
        }
    }
}
// (Stopped or failed while it loaded: the step says it didn't finish. As a `finally`: it runs when the round is
// dropped, too.)
impl Drop for Trail {
    fn drop(&mut self) {
        self.hush();
        if self.ok.get() {
            self.loaded();
            return;
        }
        let (stopped, name) = (self.signal.aborted(), self.found.provider.name.clone());
        let failed = self.step(|p| {
            p.status = ToolStatus::Error;
            p.note = Some(if stopped { "Stopped".into() } else { format!("{name} didn't answer") });
        });
        if let Some(p) = failed {
            (self.send)(ChatEvent::Tool { part: p });
        }
    }
}

// (A model on another computer, a small one especially, may take long to load before its first word: the trail
// says so after a few seconds, instead of nothing. Stop cancels it as any answer.)
pub async fn ask_round(t: &Turn, messages: Rc<Vec<ModelMessage>>, defs: Rc<Vec<ToolDef>>) -> Res<Answer> {
    let found = t.found.clone();
    let chat_id = t.chat.borrow().id.clone();
    // (Strata says what it is at: reading the conversation in is the slow part, and it has one reader for everything.)
    let trail = Rc::new(Trail {
        found: found.clone(),
        signal: t.signal.clone(),
        send: t.send.clone(),
        save: t.save.clone(),
        parts: t.parts.clone(),
        since: js::now(),
        quiet: Cell::new(found.provider.id != "strata"),
        said: RefCell::default(),
        loading: RefCell::default(),
        timer: RefCell::default(),
        watch: RefCell::default(),
        ok: Cell::new(false),
    });
    if !trail.quiet.get() {
        let w = Rc::downgrade(&trail);
        let watch = go(async move {
            loop {
                sleep(400).await;
                let live = strata_news(800).await.and_then(|n| n.get("live").cloned()).filter(|l| !l.is_null());
                let Some(tr) = w.upgrade() else { return };
                let Some(live) = live.filter(|_| !tr.quiet.get()) else { continue };
                // (At it for longer than this was asked: another request. Reading this very conversation ahead counts
                // as ours.)
                let theirs = live.get("state").and_then(Value::as_str) != Some("idle")
                    && js::number(live.get("elapsed_s").unwrap_or(&Value::Null)) * 1000.0
                        > (js::now() - tr.since + 500) as f64
                    && !ahead_is_reading(&chat_id);
                let words = if theirs {
                    "Waiting: the model is busy with something else".to_string()
                } else {
                    crate::code::harness::phase_words(&live)
                };
                tr.tell(&words);
            }
        });
        trail.watch.replace(Some(watch.abort_handle()));
    }
    let w = Rc::downgrade(&trail);
    let timer = after(LOADING_AFTER_MS, move || {
        let Some(tr) = w.upgrade() else { return };
        if tr.found.provider.place != ModelPlace::Network || tr.signal.aborted() {
            return;
        }
        let part = ToolPart {
            id: format!("load-{}", base36(js::now().max(0) as u64)),
            app: String::new(),
            name: "load_model".into(),
            label: format!("Loading the model on {}", tr.found.provider.name),
            status: ToolStatus::Running,
            ..ToolPart::default()
        };
        tr.loading.replace(Some(part.id.clone()));
        tr.parts.borrow_mut().push(Part::Tool(part.clone()));
        (tr.send)(ChatEvent::Tool { part });
        (tr.save)();
    });
    trail.timer.replace(Some(timer));
    let (on_text, on_thinking) = {
        let (tr, grow) = (trail.clone(), t.grow.clone());
        let text: crate::ai::OnText = Rc::new(move |d: &str| {
            tr.loaded();
            grow(Flow::Text, d);
        });
        let (tr, grow, no_think) = (trail.clone(), t.grow.clone(), t.no_think);
        let thinking: crate::ai::OnText = Rc::new(move |d: &str| {
            tr.loaded();
            if !no_think {
                grow(Flow::Thinking, d);
            }
        });
        (text, thinking)
    };
    let ask = Ask {
        provider: found.provider,
        model: found.model,
        messages,
        tools: defs,
        signal: t.signal.clone(),
        on_text,
        on_thinking,
        no_think: t.no_think,
        level: talk_level(t.talk.as_ref()),
        most: None,
    };
    let got = ask_model(ask).await;
    trail.ok.set(got.is_ok());
    drop(trail);
    got
}
