// A page checked in one go (opened, its errors, a picture), for the builder's rounds (loops/).
use super::look::look_at;
use super::open::open_in;
use super::pages::address_of;
use super::protocol::send;
use super::session::with;
use super::shot::shoot;
use super::state::{HEIGHT, WIDTH};
use serde_json::json;

/// `ok`: it loaded and the server didn't answer with an error (the console's errors and the failed requests are in
/// `errors`, whatever `ok` says). `look`: what can be measured of how it looks (look.rs).
#[derive(Clone, Debug, Default)]
pub struct PageCheck {
    pub ok: bool,
    pub title: String,
    pub status: i64,
    pub errors: Vec<String>,
    pub png: Option<Vec<u8>>,
    pub look: Option<String>,
}

/// Opens the URL in that chat's headless browser, waits for it to load, collects the console's errors and failed
/// requests, takes a picture.
pub async fn page_check(chat_id: &str, url: &str) -> PageCheck {
    let work = async {
        let address = address_of(chat_id, url)?;
        with(chat_id, true, |b| async move {
            // (Always at the usual size, whatever the builder last set.)
            let (w, h) = {
                let s = b.s.borrow();
                (s.width, s.height)
            };
            if w != WIDTH || h != HEIGHT {
                let metrics = json!({ "width": WIDTH, "height": HEIGHT, "deviceScaleFactor": 1, "mobile": false });
                send(&b, "Emulation.setDeviceMetricsOverride", metrics, 10_000).await?;
                let mut s = b.s.borrow_mut();
                s.width = WIDTH;
                s.height = HEIGHT;
            }
            let r = open_in(&b, &address).await?;
            if !r.loaded {
                let errors = vec![format!("The page didn't open: {}.", r.why)];
                return Ok(PageCheck { ok: false, status: r.status, errors, ..Default::default() });
            }
            let mut errors = r.errors;
            errors.extend(r.failed.iter().map(|f| format!("Request failed: {f}")));
            if !r.why.is_empty() {
                errors.push(format!("It {}.", r.why));
            }
            let png = shoot(&b, false).await.ok().map(|s| s.png);
            let seen = look_at(&b).await.unwrap_or_default();
            Ok(PageCheck {
                ok: r.status < 400,
                title: r.title,
                status: r.status,
                errors,
                png,
                look: (!seen.is_empty()).then_some(seen),
            })
        })
        .await
    };
    work.await.unwrap_or_else(|e| PageCheck { errors: vec![e.message], ..Default::default() })
}
