// The routes of /api/loop (listed in shared/loops): start, watch, read, change, pause, resume, stop, say, pictures.
use super::base::{ACTIVE, dir_of};
use super::begin::begin;
use super::control::{change, resume, stop};
use super::drive::take_up_soon;
use super::state::{ENTRIES, PAGES, entry_of, save, set, tally, told};
use crate::base::reply::{events, set as header, whole};
use crate::base::{Fail, Handled, Req, Value, every, go, js, json};
use crate::runs::queue_run;
use crate::shared::loops::LoopStatus;
use serde::Serialize;
use std::fs;
use std::rc::Rc;

fn answer(status: u16, body: &impl Serialize) -> Handled {
    Ok(Some(whole(status, &[("content-type", "application/json; charset=utf-8")], js::json(body))))
}
fn refused(status: u16, error: &str) -> Handled {
    answer(status, &json!({ "error": error }))
}

/// GET /api/loop/watch: the loops as they change, to a page.
fn watch() -> Handled {
    let (out, mut r) = events();
    header(&mut r, "connection", "keep-alive");
    header(&mut r, "x-accel-buffering", "no");
    // (First the loops that are under way, so a page that just opened has them.)
    let all: Vec<_> = ENTRIES.with_borrow(|m| m.values().cloned().collect());
    for e in all {
        let status = e.status();
        if ACTIVE.contains(&status) || status == LoopStatus::Paused {
            out.write(told(&e));
        }
    }
    out.write(": ready\n\n");
    PAGES.with_borrow_mut(|p| p.push(out.clone()));
    let beat = {
        let out = out.clone();
        every(20_000, move || {
            out.write(": beat\n\n");
        })
    };
    go(async move {
        out.closed().await;
        beat.stop();
        PAGES.with_borrow_mut(|p| p.retain(|x| !x.same(&out)));
    });
    Ok(Some(r))
}

/// GET /api/loop/:chatId/shot/:name. (A chat without a loop has pictures too, when it looked at a page.)
fn shot(chat_id: &str, name: &str) -> Handled {
    let file = (re!(r"^[\w-]{1,60}\.png$").is_match(name) && re!(r"^[\w-]{6,40}$").is_match(chat_id))
        .then(|| dir_of(chat_id).join("shots").join(name));
    let Some(bytes) = file.filter(|f| f.exists()).and_then(|f| fs::read(f).ok()) else {
        return refused(404, "That picture isn't there (anymore).");
    };
    Ok(Some(whole(200, &[("content-type", "image/png"), ("cache-control", "private, max-age=86400")], bytes)))
}

/// /api/loop/…; None: not one of them.
pub async fn handle_loop(req: &Rc<Req>) -> Handled {
    let p = req.path();
    if !p.starts_with("/api/loop/") {
        return Ok(None);
    }
    take_up_soon();
    let method = req.method();
    let body = if method == "GET" { Value::Null } else { req.json().await? };
    let body = if js::truthy(&body) { body } else { json!({}) };
    let mut rest: Vec<String> = Vec::new();
    for part in p["/api/loop".len()..].split('/').filter(|x| !x.is_empty()) {
        rest.push(js::decode(part).ok_or_else(|| Fail::kind("URIError", "URI malformed"))?);
    }
    if method == "POST" && rest.len() == 1 && rest[0] == "start" {
        let (status, b) = begin(&body).await;
        return answer(status, &b);
    }
    if method == "GET" && rest.len() == 1 && rest[0] == "watch" {
        return watch();
    }
    if rest.is_empty() || rest.len() > 3 {
        return Ok(None);
    }
    let e = entry_of(&rest[0]);
    if method == "GET" && rest.len() == 3 && rest[1] == "shot" {
        return shot(&rest[0], &rest[2]);
    }
    let Some(e) = e else { return refused(404, "That chat has no loop.") };
    let state = |e: &super::base::Entry| -> Handled {
        let body = e.with(|s| js::json(&s.l));
        Ok(Some(whole(200, &[("content-type", "application/json; charset=utf-8")], body)))
    };
    if method == "GET" && rest.len() == 1 {
        tally(&e);
        return state(&e);
    }
    if method == "PATCH" && rest.len() == 1 {
        let wrong = change(&e, &body);
        return if wrong.is_empty() { state(&e) } else { refused(400, &wrong) };
    }
    if method != "POST" || rest.len() != 2 {
        return Ok(None);
    }
    match rest[1].as_str() {
        "pause" => {
            // (The step that runs is let finish: until then it says `pausing`. One that only waits is paused at once.)
            let status = e.status();
            if ACTIVE.contains(&status) {
                if e.with(|s| s.driving) && status != LoopStatus::Holding {
                    e.with(|s| s.l.pausing = Some(true));
                    save(&e);
                } else {
                    if let Some(c) = e.with(|s| s.ctrl.clone()) {
                        c.abort("This operation was aborted");
                    }
                    set(&e, LoopStatus::Paused, None);
                }
            }
            state(&e)
        }
        "resume" => {
            let wrong = resume(&e, &body);
            if wrong.is_empty() { state(&e) } else { refused(409, &wrong) }
        }
        "stop" => {
            stop(&e).await;
            state(&e)
        }
        "say" => {
            let text = js::cut(
                js::trim(&body.get("text").filter(|t| js::truthy(t)).map(js::text).unwrap_or_default()),
                20_000,
            )
            .to_string();
            if text.is_empty() {
                return refused(400, "Nothing to say.");
            }
            // (While the builder works it reads the note at its next break, as any message; otherwise with its next
            // round.)
            let status = e.status();
            if !matches!(status, LoopStatus::Building | LoopStatus::Waiting) || !queue_run(&e.chat_id, &text) {
                e.with(|s| {
                    let says = &mut s.mine.says;
                    says.push(text);
                    let extra = says.len().saturating_sub(20);
                    says.drain(..extra);
                });
                save(&e);
            }
            answer(200, &json!({ "ok": true }))
        }
        _ => Ok(None),
    }
}
