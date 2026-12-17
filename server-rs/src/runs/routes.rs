// The routes of /api/runs: start, list, watch, follow and stop turns, and the queue of what the person sends meanwhile.
use super::access::{run_states, stop_run, watch_run};
use super::start::start_run;
use super::state::{PAGES, STATES, live};
use super::turn_of::turn_of;
use crate::base::*;
use crate::shared::projects::RunState;
use crate::shared::runs::Queued;

fn json(status: u16, b: &impl serde::Serialize) -> Handled {
    Ok(Some(reply::whole(status, &[("content-type", "application/json; charset=utf-8")], js::json(b))))
}
fn error(status: u16, message: &str) -> Handled {
    json(status, &json!({ "error": message }))
}
fn refused(e: Fail) -> Handled {
    error(if e.is("Busy") { 409 } else { 400 }, &e.message)
}

/// /api/runs and below. None: not one of them.
pub async fn handle_runs(req: &Rc<Req>) -> Handled {
    let p = req.path();
    if p != "/api/runs" && !p.starts_with("/api/runs/") {
        return Ok(None);
    }
    let method = req.method();
    let rest: Vec<String> = js::from(p, "/api/runs".len() as isize)
        .split('/')
        .filter(|s| !s.is_empty())
        .map(|s| js::decode(s).unwrap_or_else(|| s.to_string()))
        .collect();
    let at = |i: usize| rest.get(i).map_or("", String::as_str);
    if method == "GET" && rest.is_empty() {
        return json(200, &run_states());
    }
    if method == "POST" && rest.is_empty() {
        let body = req.json().await?;
        return match turn_of(&body) {
            Err(why) => error(400, &why),
            Ok(turn) => match start_run(turn, vec![]).await {
                Ok(id) => json(200, &json!({ "chatId": id })),
                Err(e) => refused(e),
            },
        };
    }
    if method == "GET" && rest.len() == 1 && at(0) == "watch" {
        let (out, r) = reply::stream(
            200,
            &[
                ("content-type", "text/event-stream"),
                ("cache-control", "no-cache"),
                ("connection", "keep-alive"),
                ("x-accel-buffering", "no"),
            ],
        );
        // (First what's going on now, so a page that just opened has its dots.)
        STATES.with_borrow(|s| {
            for s in s.values().filter(|s| s.state != RunState::Idle) {
                out.write(format!("data: {}\n\n", js::json(s)));
            }
        });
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
            PAGES.with_borrow_mut(|p| p.retain(|o| !o.same(&out)));
        });
        return Ok(Some(r));
    }
    if method == "GET" && rest.len() == 2 && at(1) == "events" {
        return Ok(Some(watch_run(at(0))));
    }
    if method == "POST" && rest.len() == 2 && at(1) == "stop" {
        return json(200, &json!({ "ok": stop_run(at(0)) }));
    }
    // What the person sends while the chat works: queued, taken back, changed, or sent now.
    if at(1) == "queue" && (2..=4).contains(&rest.len()) {
        let run = live(at(0));
        let body = req.json().await?;
        if method == "POST" && rest.len() == 2 {
            let mut b = if body.is_object() { body } else { json!({}) };
            b["chatId"] = json!(at(0));
            let turn = match turn_of(&b) {
                Err(why) => return error(400, &why),
                Ok(t) => t,
            };
            let images = (!turn.images.is_empty()).then(|| turn.images.clone());
            let q = Queued { id: js::uuid(), text: turn.text.clone(), images, at: js::now() };
            if let Some(run) = run {
                run.inbox.add(q.clone());
                return json(200, &q);
            }
            // Nothing running (any more): it's simply the next turn, when the request says with which model.
            if turn.model.is_empty() {
                return error(409, "This chat isn't working any more: send it as a message.");
            }
            return match start_run(turn, vec![]).await {
                Ok(_) => {
                    let mut v = serde_json::to_value(&q)?;
                    v["started"] = json!(true);
                    json(200, &v)
                }
                Err(e) => refused(e),
            };
        }
        let late = || error(409, "It was picked up already.");
        let Some(run) = run else { return late() };
        if method == "DELETE" && rest.len() == 3 {
            return if run.inbox.remove(at(2)).await { json(200, &json!({ "ok": true })) } else { late() };
        }
        if method == "PATCH" && rest.len() == 3 {
            let text = js::text(body.get("text").unwrap_or(&Value::Null));
            let text = js::cut(if js::truthy(body.get("text").unwrap_or(&Value::Null)) { &text } else { "" }, 200_000);
            if js::trim(text).is_empty() {
                return error(400, "Nothing to send");
            }
            return match run.inbox.edit(at(2), text).await {
                Some(q) => json(200, &q),
                None => late(),
            };
        }
        if method == "POST" && rest.len() == 4 && at(3) == "now" {
            let Some(q) = run.inbox.queue().into_iter().find(|x| x.id == at(2)) else { return late() };
            // The harness can be interrupted and goes on with what waits; any other turn is ended and a new one
            // started with it.
            match run.inbox.interrupt() {
                Some(interrupt) => interrupt(),
                None => {
                    *run.then.borrow_mut() = Some(q);
                    run.cancel.abort("Cancelled");
                }
            }
            return json(200, &json!({ "ok": true }));
        }
    }
    Ok(None)
}
