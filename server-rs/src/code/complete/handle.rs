// One suggestion asked for (a newer one with the same id drops the older).
use super::ollama::ollama;
use super::openai::{claude, open_ai};
use super::request::Job;
use super::settings::{AFTER, BEFORE, PATIENCE, read};
use super::tidy::tidy;
use crate::base::*;
use crate::code::kept_away::kept_away;
use crate::code::workspace::common::bad;
use crate::shared::network::ModelPlace;
use crate::shared::types::ProviderKind;
use std::cell::{Cell, RefCell};
use std::collections::HashMap;

thread_local! {
    pub static RUNNING: RefCell<HashMap<String, (u64, Signal)>> = RefCell::default();
    static NEXT: Cell<u64> = const { Cell::new(0) };
}

pub async fn suggest(b: &Value, gone: &Signal) -> Res<Value> {
    let s = read();
    let id = b["id"].as_str().filter(|i| js::len(i) <= 80).unwrap_or("").to_string();
    let (Some(before), Some(after), Some(path)) = (b["before"].as_str(), b["after"].as_str(), b["path"].as_str())
    else {
        return Err(bad(400, "A suggestion needs the file's name and the text around the cursor."));
    };
    if s.model.is_empty() {
        return Err(bad(400, "No model is picked for suggestions yet. Pick one under Settings → Code editor."));
    }
    if kept_away(&b["root"], &b["rel"]) {
        return Err(bad(403, "This file is kept from the model (the project's settings), so nothing of it is sent."));
    }
    let Some(found) = crate::ai::find_model(&s.model) else {
        let short = s.model.find("::").map_or(&s.model[..], |k| &s.model[k + 2..]);
        return Err(bad(
            400,
            &format!(
                "The model picked for suggestions ({short}) isn't there any more. Pick another under Settings → Code editor."
            ),
        ));
    };
    // Whole lines at the far ends, so the model doesn't start in the middle of a word.
    let mut before = re!(r"\r\n?").replace_all(before, "\n").into_owned();
    let mut after = re!(r"\r\n?").replace_all(after, "\n").into_owned();
    if js::len(&before) > BEFORE {
        let end = js::from(&before, -(BEFORE as isize));
        before = end.find('\n').map_or(end, |k| &end[k + 1..]).to_string();
    }
    if js::len(&after) > AFTER {
        let start = js::cut(&after, AFTER);
        after = match start.rfind('\n') {
            Some(nl) if nl > 0 => &start[..nl],
            _ => start,
        }
        .to_string();
    }
    let ctrl = Signal::new();
    let n = NEXT.replace(NEXT.get() + 1);
    if !id.is_empty() {
        if let Some((_, old)) = RUNNING.with_borrow_mut(|r| r.insert(id.clone(), (n, ctrl.clone()))) {
            old.abort("replaced");
        }
    }
    let language = b["language"].as_str().map_or(String::new(), |l| js::cut(l, 60).to_string());
    let signal = Signal::any(&[&ctrl, &Signal::timeout(PATIENCE)]);
    let job = Job {
        provider: found.provider.clone(),
        model: found.model.clone(),
        name: js::from(path, -300).to_string(),
        language,
        before,
        after,
        size: s.size,
        wake: s.wake,
        signal,
    };
    let ask = async {
        match found.provider.kind {
            ProviderKind::Ollama => ollama(&job).await,
            ProviderKind::Claude => claude(&job).await,
            ProviderKind::Openai => open_ai(&job).await,
        }
    };
    // (The page gone: nobody waits for the suggestion.)
    let raw = tokio::select! {
        r = ask => r,
        () = gone.wait() => { ctrl.abort("gone"); Err(ctrl.reason()) }
    };
    if !id.is_empty() {
        RUNNING.with_borrow_mut(|r| {
            if r.get(&id).is_some_and(|(k, _)| *k == n) {
                r.remove(&id);
            }
        });
    }
    let e = match raw {
        Ok(raw) => return Ok(json!({ "text": tidy(&raw, &job) })),
        Err(e) => e,
    };
    if ctrl.aborted() {
        return Ok(json!({ "text": "", "cancelled": true }));
    }
    if e.status.is_some() {
        return Err(e);
    }
    let (msg, name) = (&e.message, &found.provider.name);
    if e.is("TimeoutError") || re!(r"(?i)timed? ?out").is_match(msg) {
        let secs = PATIENCE / 1000;
        let why = format!("{} took longer than {secs} seconds. A smaller model suits suggestions better.", found.model);
        return Err(bad(504, &why));
    }
    if re!(r"(?i)fetch failed|ECONNREFUSED|ENOTFOUND").is_match(msg) {
        let why = if found.provider.place == ModelPlace::Network {
            format!("{name} isn't answering: is that computer on?")
        } else {
            let more = if found.provider.local {
                ": start it, or pick another model under Settings → Code editor"
            } else {
                ""
            };
            format!("{name} doesn't answer{more}.")
        };
        return Err(bad(502, &why));
    }
    Err(bad(502, &format!("{name} gave no suggestion: {msg}")))
}
