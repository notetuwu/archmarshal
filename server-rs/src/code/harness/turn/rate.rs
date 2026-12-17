// How fast the model writes and what it's at, said to the page once a second while a turn works; and, for Strata,
// when one request gets nowhere.
use super::super::models::How;
use super::state::Turn;
use crate::base::*;
use crate::shared::types::ChatEvent;
use std::cell::RefCell;

/// What Strata says it's at, in the status line's words ("" when it's only thinking or writing text, which the page
/// already shows). Reading a long conversation in is the slow part of a step: it says how far it got.
pub fn phase_words(live: &Value) -> String {
    if !js::truthy(live) || live["state"] == "idle" {
        return String::new();
    }
    let phase = if js::truthy(&live["phase"]) { js::text(&live["phase"]) } else { String::new() };
    if let Some(m) = re!(r"(?i)tool call: *(\w+)").captures(&phase) {
        return format!("Writing a {} call", &m[1]);
    }
    let (done, all) = (js::number(&live["prompt_read"]), js::number(&live["prompt_total"]));
    let reading = !live["prompt_read"].is_null() && js::truthy(&live["prompt_total"]) && done < all;
    if re!(r"(?i)prefill|prompt|read").is_match(&phase) || reading {
        return if all > 0.0 && done >= 0.0 {
            format!("Reading the conversation ({}%)", js::num((done / all * 100.0 + 0.5).floor()))
        } else {
            "Reading the conversation".into()
        };
    }
    String::new()
}

#[derive(Default)]
struct Seen {
    last_rate: i64,
    last_doing: String,
    last_slow: String,
    progress: f64,
    still_for: u32,
    last_elapsed: f64,
    last_request: Option<String>,
}

/// Strata's own view: (tokens a second, what it's at, why it may be stuck).
async fn strata(seen: &RefCell<Seen>) -> (i64, String, String) {
    let url = format!("{}/metrics", crate::store::read_settings().ai.strata_url);
    let ask = client::http().get(url).timeout(std::time::Duration::from_millis(800)).send();
    let m: Value = match ask.await {
        Ok(r) => r.json().await.unwrap_or(Value::Null),
        Err(_) => Value::Null,
    };
    let live = &m["live"];
    let req = m["requests"].as_array().and_then(|a| a.first()).cloned().unwrap_or(Value::Null);
    let mut tok_s = 0;
    let doing = phase_words(live);
    let mut slow = String::new();
    let n = |v: &Value| {
        let x = js::number(v);
        if x.is_nan() { 0.0 } else { x }
    };
    // Stuck: one request gets nowhere. Slow is not stuck (slow shows as the speed beside the time), and neither is
    // thinking, or a row of short requests with steps between them: the hint comes only when what it has read and
    // written for the request it is on hasn't changed for 60 s on end, or when it has been on one request for
    // 4 minutes without saying how far it is. A restart lays it out anew.
    let busy = js::truthy(live) && live["state"] != "idle";
    let got = n(&live["prompt_read"]) + n(&live["generated"]);
    let elapsed = n(&live["elapsed_s"]);
    // (While it reads, Strata doesn't always say how far it got: then only the 4 minutes count.)
    let said = !live["prompt_read"].is_null() || js::number(&live["generated"]) > 0.0;
    let mut s = seen.borrow_mut();
    // (Another request, known by its clock starting again or its counts differing: the wait starts again with it.
    // Counting on from the request before made a turn of many short steps look stuck.)
    if !busy || elapsed < s.last_elapsed || got != s.progress {
        s.progress = if busy { got } else { -1.0 };
        s.still_for = 0;
    } else if said {
        s.still_for += 1;
    }
    s.last_elapsed = if busy { elapsed } else { 0.0 };
    let silent = busy && !said && elapsed > 240.0;
    if s.still_for >= 60 || silent {
        slow = if live["state"] == "reading" || !(js::number(&live["generated"]) > 0.0) {
            format!(
                "It has been reading the conversation for {} s without getting further.",
                js::num((n(&live["elapsed_s"]) + 0.5).floor())
            )
        } else {
            format!("It hasn't written a word for {} s.", s.still_for)
        };
    }
    let id = req["id"].as_str().filter(|i| !i.is_empty());
    if busy && js::number(&live["generated"]) >= 16.0 && js::number(&live["tok_s"]) > 0.0 {
        tok_s = (js::number(&live["tok_s"]) + 0.5).floor() as i64;
    } else if let (Some(id), Some(last)) = (id, &s.last_request) {
        if id != last && js::number(&req["output_tokens"]) >= 16.0 {
            tok_s = (n(&req["decode_tok_s"]) + 0.5).floor() as i64;
        }
    }
    s.last_request = Some(id.unwrap_or("").to_string());
    (tok_s, doing, slow)
}

/// Says, once a second, how fast it writes and what it is at (the timer, for finish to stop). How fast it writes:
/// Strata's own count when it's Strata, else what streamed in (about four characters a token). Between two requests
/// to the model (a step runs) the last speed stays: it says how fast the model is, not that it has stopped. A request
/// that was over before it could be watched still counts, by what Strata measured of it.
pub fn start_rate(t: &Rc<Turn>) -> Timer {
    let seen = Rc::new(RefCell::new(Seen { last_rate: -1, progress: -1.0, ..Seen::default() }));
    let t = Rc::downgrade(t);
    every(1000, move || {
        let (t, seen) = (t.clone(), seen.clone());
        go(async move {
            let Some(t) = t.upgrade() else { return };
            let chars = std::mem::take(&mut t.s.borrow_mut().chars);
            let (mut tok_s, mut doing, mut slow) =
                (if chars >= 40 { (chars as f64 / 4.0 + 0.5).floor() as i64 } else { 0 }, String::new(), String::new());
            if t.how == How::Strata {
                (tok_s, doing, slow) = strata(&seen).await;
            }
            if t.settled() {
                return;
            }
            // (Its turn is through, and it waits for what runs in the background.)
            {
                let s = t.s.borrow();
                if s.idle && !s.bg.is_empty() {
                    doing = if s.bg.len() == 1 {
                        format!("In the background: {}", s.bg[0].1)
                    } else {
                        format!("{} tasks in the background", s.bg.len())
                    };
                }
            }
            let mut s = seen.borrow_mut();
            if (tok_s > 0 && tok_s != s.last_rate) || doing != s.last_doing || slow != s.last_slow {
                if tok_s > 0 {
                    s.last_rate = tok_s;
                }
                s.last_doing = doing.clone();
                s.last_slow = slow.clone();
                let rate = if s.last_rate > 0 { s.last_rate as f64 } else { 0.0 };
                drop(s);
                (t.r.send)(ChatEvent::Rate {
                    tok_s: rate,
                    doing: Some(doing),
                    slow: (!slow.is_empty()).then_some(slow),
                });
            }
        });
    })
}
