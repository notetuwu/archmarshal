// Taking a picture of the page (what shows in the window, or the whole page), as PNG or JPEG for a model.
use super::look::look_at;
use super::open::title_of;
use super::protocol::{ask, send, settle};
use super::read::js_round;
use super::session::with;
use super::state::{Browser, HEAVY, LONGEST, TALLEST};
use crate::base::{Fail, Res, js};
use base64::Engine;
use serde_json::{Value, json};

/// A picture of the page (screenshot): the PNG, what's sent to the model (a JPEG when the PNG is heavy), its size,
/// the page's title and address, a note of what it shows, and what was measured on the page (`look`).
#[derive(Clone, Debug, Default)]
pub struct Shot {
    pub png: Vec<u8>,
    pub image: Vec<u8>,
    /// "image/png" or "image/jpeg".
    pub mime: &'static str,
    pub width: i64,
    pub height: i64,
    pub title: String,
    pub url: String,
    pub note: String,
    pub look: String,
}

/// The pixels of a capture as it comes (base64).
pub fn decode(v: &Value) -> Res<Vec<u8>> {
    let data = v["data"].as_str().unwrap_or("");
    base64::engine::general_purpose::STANDARD.decode(data).map_err(|e| Fail::new(e.to_string()))
}

pub async fn shoot(b: &Browser, full: bool) -> Res<Shot> {
    let m = ask(b, "Page.getLayoutMetrics").await?;
    let (bw, bh) = {
        let s = b.s.borrow();
        (s.width as f64, s.height as f64)
    };
    let n = |v: &Value, or: f64| v.as_f64().unwrap_or(or);
    let has_view = js::truthy(&m["cssVisualViewport"]);
    let view = &m["cssVisualViewport"];
    let (vw, vh) = if has_view { (n(&view["clientWidth"], 0.0), n(&view["clientHeight"], 0.0)) } else { (bw, bh) };
    let (vx, vy) = if has_view { (n(&view["pageX"], 0.0), n(&view["pageY"], 0.0)) } else { (0.0, 0.0) };
    let content = &m["cssContentSize"];
    let (cw, ch) = if js::truthy(content) { (n(&content["width"], 0.0), n(&content["height"], 0.0)) } else { (bw, bh) };
    let whole = ch.ceil();
    let w = (if full { vw.max(cw.min(2400.0)) } else { vw }).ceil();
    let h = (if full { whole.max(vh).min(TALLEST) } else { vh }).ceil();
    let scale = (LONGEST / w.max(h)).min(1.0);
    let clip = json!({
        "x": if full { 0.0 } else { vx }, "y": if full { 0.0 } else { vy }, "width": w, "height": h, "scale": scale
    });
    let take = |format: &'static str| {
        let mut ask = json!({ "format": format, "clip": clip, "captureBeyondViewport": full });
        if format == "jpeg" {
            ask["quality"] = 82.into();
        }
        async move { decode(&send(b, "Page.captureScreenshot", ask, 25_000).await?) }
    };
    let png = take("png").await?;
    let heavy = png.len() > HEAVY;
    let image = if heavy { take("jpeg").await? } else { png.clone() };
    let note = if !full {
        let more = if whole > h + 40.0 {
            format!(
                ", of a page {} px high (scrolled to {}; \"full\": true takes all of it)",
                js::num(whole),
                js_round(vy)
            )
        } else {
            String::new()
        };
        format!("what shows in the window, {}×{} px{more}", js::num(w), js::num(h))
    } else if whole > TALLEST {
        format!("the first {} of its {} px in height", js::num(TALLEST), js::num(whole))
    } else {
        format!("the whole page, {}×{} px", js::num(w), js::num(h))
    };
    Ok(Shot {
        png,
        image,
        mime: if heavy { "image/jpeg" } else { "image/png" },
        width: js_round(w * scale),
        height: js_round(h * scale),
        title: title_of(b).await,
        url: b.url(),
        note,
        look: String::new(),
    })
}

/// A picture of the page as it is now (`full`: the whole page, not just what shows in the window), and a description
/// of it made without looking (`look`, for a model that can't see pictures).
pub async fn screenshot(chat_id: &str, full: bool) -> Res<Shot> {
    with(chat_id, false, |b| async move {
        settle(&b, 2500).await;
        let mut shot = shoot(&b, full).await?;
        shot.look = look_at(&b).await.unwrap_or_default();
        Ok(shot)
    })
    .await
}
