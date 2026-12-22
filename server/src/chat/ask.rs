// Asking the model one round of a turn, with the trail saying what keeps it: loading on another computer, or Strata busy.
use super::Turn;
use super::ahead::ahead_is_reading;
use super::prompt::{LOADING_AFTER_MS, talk_level};
use super::quiet::Quiet;
use super::trail::Trail;
use crate::ai::{Answer, Ask, ToolDef, ask_model};
use crate::base::*;
use crate::chat::Flow;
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

// (A model on another computer, a small one especially, may take long to load before its first word: the trail
// says so after a few seconds, instead of nothing. Stop cancels it as any answer.)
pub async fn ask_round(t: &Turn, messages: Rc<Vec<ModelMessage>>, defs: Rc<Vec<ToolDef>>) -> Res<Answer> {
    let found = t.found.clone();
    let chat_id = t.chat.borrow().id.clone();
    let desktop_level = crate::uia::take_effort(&chat_id);
    crate::uia::overlay::round(&chat_id);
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
                    && js::number_of(live.get("elapsed_s")) * 1000.0 > (js::now() - tr.since + 500) as f64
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
        // (Or Basalt while it reads its pack in, which takes as long.)
        let slow = tr.found.provider.place == ModelPlace::Network
            || (tr.found.provider.id == "basalt" && crate::basalt::basalt_starting());
        if !slow || tr.signal.aborted() {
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
    // (A conversation that needn't answer everything: what's not worth saying is held back, quiet.rs.)
    let quiet = Rc::new(RefCell::new(Quiet::new(t.talk.as_ref(), &messages)));
    let (on_text, on_thinking) = {
        let (tr, grow, chat) = (trail.clone(), t.grow.clone(), t.chat.borrow().id.clone());
        let quiet = quiet.clone();
        let text: crate::ai::OnText = Rc::new(move |d: &str| {
            tr.loaded();
            let d = &quiet.borrow_mut().next(d);
            if d.is_empty() {
                return;
            }
            grow(Flow::Text, d);
            // (Also in the speech bubble on the screen, when this turn works on the desktop.)
            crate::uia::overlay::write(&chat, d);
        });
        let (tr, grow, no_think, chat) = (trail.clone(), t.grow.clone(), t.no_think, t.chat.borrow().id.clone());
        let thinking: crate::ai::OnText = Rc::new(move |d: &str| {
            tr.loaded();
            crate::uia::overlay::status(&chat, "Thinking");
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
        // (The desktop tools' routine steps ask for little or no thinking; a step that failed or surprised leaves
        // it to the settings — uia/state.rs. The conversation's own choice wins when there is one.)
        level: talk_level(t.talk.as_ref()).or(desktop_level),
        most: None,
    };
    let say = ask.on_text.clone();
    let mut got = ask_model(ask).await;
    if let Ok(a) = &mut got {
        let (rest, kept) = quiet.borrow_mut().end(!a.tool_calls.is_empty());
        if !rest.is_empty() {
            quiet.replace(Quiet::new(None, &[]));
            say(&rest);
        }
        // (Nothing at all said or done: an answer that's empty on purpose, not one that never came.)
        if rest.is_empty() && kept.is_some() && t.parts.borrow().iter().all(|p| p.kind() == "thinking") {
            (t.grow)(Flow::Text, "");
        }
        a.text = kept.unwrap_or(std::mem::take(&mut a.text));
    }
    trail.ok.set(got.is_ok());
    drop(trail);
    got
}
