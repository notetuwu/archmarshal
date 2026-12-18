// Reading the page without a picture: what's written on it, what its console said, and the window's size.
use super::open::{evaluate, title_of};
use super::protocol::{send, settle};
use super::session::with;
use super::state::{HEIGHT, WIDTH};
use crate::base::{Res, js};
use serde_json::json;

/// What's written on the page, as a reader would take it in: headings, links, buttons and fields marked. (The
/// TypeScript's own script, word for word.)
const READ: &str = include_str!("read.txt");

pub async fn text(chat_id: &str) -> Res<String> {
    with(chat_id, false, |b| async move {
        settle(&b, 2000).await;
        let said = evaluate(&b, &format!("{READ}(6000)"), 8000).await?;
        let said = if js::truthy(&said) { js::text(&said) } else { String::new() };
        let title = title_of(&b).await;
        let title = if title.is_empty() { String::new() } else { format!("“{title}” ") };
        let said = if said.is_empty() { "(Nothing is written on this page.)".to_string() } else { said };
        Ok(format!("{title}({}):\n\n{said}", b.url()))
    })
    .await
}

/// The console's errors and the failed requests since the page opened.
pub async fn console_of(chat_id: &str) -> Res<String> {
    with(chat_id, false, |b| async move {
        settle(&b, 1500).await;
        let s = b.s.borrow();
        let list = |l: &[String]| l.iter().map(|e| format!("- {e}")).collect::<Vec<_>>().join("\n");
        let mut all = Vec::new();
        if !s.errors.is_empty() {
            all.push(format!("Console errors ({}):\n{}", s.errors.len(), list(&s.errors)));
        }
        if !s.failed.is_empty() {
            all.push(format!("Requests that failed ({}):\n{}", s.failed.len(), list(&s.failed)));
        }
        let wrote = if s.logged.is_empty() {
            String::new()
        } else {
            format!("\nWhat the page wrote to its console (the last {}):\n{}", s.logged.len(), list(&s.logged))
        };
        Ok(if all.is_empty() {
            format!("No errors in the console and no failed requests since {} opened.{wrote}", s.url)
        } else {
            format!("{}{wrote}", all.join("\n"))
        })
    })
    .await
}

/// The window's size, for a look at the page as a phone or a small screen shows it.
pub async fn viewport(chat_id: &str, width: f64, height: f64) -> Res<String> {
    let or = |n: f64, usual: i64| if n == 0.0 || n.is_nan() { usual as f64 } else { n };
    let w = js_round(or(width, WIDTH).clamp(280.0, 2560.0));
    let h = js_round(or(height, HEIGHT).clamp(300.0, 2000.0));
    with(chat_id, true, |b| async move {
        let metrics = json!({ "width": w, "height": h, "deviceScaleFactor": 1, "mobile": false });
        send(&b, "Emulation.setDeviceMetricsOverride", metrics, 10_000).await?;
        {
            let mut s = b.s.borrow_mut();
            s.width = w;
            s.height = h;
        }
        settle(&b, 2500).await;
        let wide = evaluate(&b, "document.documentElement.scrollWidth - innerWidth", 3000).await.unwrap_or_default();
        let wide = js::number(&wide);
        let phone = if w <= 600 { " (as on a phone)" } else { "" };
        let sideways = if wide > 1.0 {
            format!(" At this width the page is {} px wider than the window (it scrolls sideways).", js::num(wide))
        } else {
            String::new()
        };
        Ok(format!("The window is now {w}×{h} px{phone}.{sideways} Take a picture with browser_screenshot to see it."))
    })
    .await
}
/// Math.round
pub fn js_round(n: f64) -> i64 {
    (n + 0.5).floor() as i64
}
