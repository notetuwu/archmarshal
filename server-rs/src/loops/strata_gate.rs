// The loop and Strata, the model on this computer: started when it isn't, waited for while it crawls, watched while
// the builder's turn runs (and restarted when it stops moving).
use super::base::{BUS_MB, E, SLOW_TOK, pause};
use super::state::{note_on, save, set};
use crate::base::{Res, Signal, client, go, js, json};
use crate::shared::loops::LoopStatus;
use crate::store::read_settings;
use serde_json::Value;
use std::cell::Cell;
use std::time::Duration;

/// Strata's own figures (what it's at, how fast, the bus); None: it doesn't answer.
pub async fn metrics() -> Option<Value> {
    let url = format!("{}/metrics", read_settings().ai.strata_url);
    client::get_json(&url, 1500).await.ok()
}
pub fn is_strata(model: &str) -> bool {
    model.starts_with("strata::")
}
fn n(v: Option<&Value>) -> f64 {
    let n = js::number(v.unwrap_or(&Value::Null));
    if n.is_finite() { n } else { 0.0 }
}
fn round(x: f64) -> String {
    js::num((x + 0.5).floor())
}

/// A tiny request to Strata: how many tokens a second it writes right now (0: it didn't answer).
async fn probe(name: &str, signal: &Signal) -> f64 {
    let at = js::now();
    let url = format!("{}/v1/chat/completions", read_settings().ai.strata_url);
    let body = json!({
        "model": name,
        "stream": false,
        "max_tokens": 64,
        "messages": [{ "role": "user", "content": "Count from 1 to 40, the numbers only." }],
    });
    let req = client::http().post(url).json(&body).timeout(Duration::from_secs(180));
    let Ok(Ok(res)) = signal.race(req.send()).await else { return 0.0 };
    let Ok(Ok(d)) = signal.race(res.json::<Value>()).await else { return 0.0 };
    let got = n(d.get("usage").and_then(|u| u.get("completion_tokens")));
    let m = metrics().await;
    let said = n(m.as_ref().and_then(|m| m.get("requests")?.get(0)?.get("decode_tok_s")));
    if said != 0.0 {
        said
    } else if got != 0.0 {
        got / (0.5f64).max((js::now() - at) as f64 / 1000.0)
    } else {
        0.0
    }
}

/// Before a call to a Strata model: it's there (started when it isn't), and it isn't crawling; while it is, the loop
/// holds: it waits 5, 10, 20, then 40 minutes at a time, and tries a tiny request after each.
pub async fn strata_gate(e: &E, model: &str) -> Res {
    if !is_strata(model) {
        return Ok(());
    }
    let (signal, name) = (e.signal(), &model["strata::".len()..]);
    if metrics().await.is_none() {
        set(e, LoopStatus::Holding, Some("The local model isn't running: it is being started."));
        crate::strata::strata_ready(name, Some(&signal)).await?;
        if metrics().await.is_none() {
            bail!("Strata isn't answering");
        }
    }
    let mut i = 0;
    while let Some(crawl) = e.with(|s| s.crawl.clone()) {
        let mins = 40u64.min(5 * 2u64.pow(i.min(10)));
        set(e, LoopStatus::Holding, Some(&format!("{crawl} It waits {mins} minutes, then tries again.")));
        pause(mins * 60_000, &signal).await?;
        let tok = probe(name, &signal).await;
        let now = if tok >= SLOW_TOK {
            None
        } else if tok > 0.0 {
            Some(format!(
                "The local model still crawls ({} tokens a second): the graphics card is busy with something else.",
                round(tok)
            ))
        } else {
            Some("The local model doesn't answer.".to_string())
        };
        e.with(|s| s.crawl = now);
        i += 1;
    }
    Ok(())
}

/// Watches Strata while the builder's turn runs: whether it crawls (said after the turn, which is let finish), and
/// whether it has stopped moving altogether (restarted, once an hour at most).
pub struct StrataWatch {
    slow_since: Cell<i64>,
    bus_high: Cell<i64>,
    got: Cell<f64>,
    moved_at: Cell<i64>,
}
impl StrataWatch {
    pub fn new() -> StrataWatch {
        StrataWatch {
            slow_since: Cell::new(0),
            bus_high: Cell::new(0),
            got: Cell::new(0.0),
            moved_at: Cell::new(js::now()),
        }
    }
    /// One look (round `r` is the open one).
    pub async fn look(&self, e: &E, r: usize) {
        let Some(m) = metrics().await else { return };
        let Some(live) = m.get("live").filter(|l| js::truthy(l)) else { return };
        let now = js::now();
        let state = live.get("state").map(js::text).unwrap_or_default();
        let busy = !state.is_empty() && state != "idle";
        let (generated, tok) = (n(live.get("generated")), n(live.get("tok_s")));
        let bus = n(m.get("hardware").and_then(|h| h.get("gpu_pcie_rx_mb")));
        let writing = busy && generated >= 16.0 && tok > 0.0;
        if writing && tok < SLOW_TOK {
            if self.slow_since.get() == 0 {
                self.slow_since.set(now);
            }
        } else if writing {
            self.slow_since.set(0);
        }
        if writing && bus > BUS_MB {
            self.bus_high.set(self.bus_high.get() + 1);
        } else if writing {
            self.bus_high.set(0);
        }
        let since = self.slow_since.get();
        if since != 0 && now - since >= 60_000 {
            let crawl = format!(
                "The local model crawls ({} tokens a second): the graphics card is busy with something else.",
                round(tok)
            );
            e.with(|s| s.crawl = Some(crawl));
        } else if self.bus_high.get() >= 6 {
            let crawl = format!(
                "The local model crawls: its memory is being moved over the bus ({:.1} GB a second), the graphics card being busy with something else.",
                bus / 1000.0
            );
            e.with(|s| s.crawl = Some(crawl));
        } else if writing && tok >= SLOW_TOK && bus <= BUS_MB {
            e.with(|s| s.crawl = None);
        }
        let read = n(live.get("prompt_read")) + generated;
        if !busy || read > self.got.get() {
            self.got.set(if busy { read } else { 0.0 });
            self.moved_at.set(now);
        } else if now - self.moved_at.get() > 5 * 60_000 {
            self.moved_at.set(now);
            let last = e.with(|s| s.mine.strata_restart.unwrap_or(0));
            if now - last < 60 * 60_000 {
                e.with(|s| {
                    s.crawl.get_or_insert_with(|| "The local model hasn't moved for 5 minutes.".into());
                });
                return;
            }
            // (Started again by the settings' own restart, which lays the model out anew on the memory that's free
            // now.)
            e.with(|s| s.mine.strata_restart = Some(now));
            note_on(e, r, "the local model didn't move for 5 minutes and was started again");
            save(e);
            let url = format!("http://127.0.0.1:{}/api/strata/restart", crate::share::api_port());
            go(async move {
                let req = client::http().post(url).header("content-type", "application/json").body("{}");
                let _ = req.timeout(Duration::from_secs(20)).send().await;
            });
        }
    }
}
