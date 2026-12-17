// How something on the page looks exactly: its computed styles and box, or the colour and what lies at a spot.
use super::open::evaluate;
use super::protocol::{send, settle};
use super::read::js_round;
use super::session::with;
use super::shot::decode;
use super::state::says;
use crate::base::{Res, js};
use serde_json::{Value, json};
use std::io::Read;

/// The styles and the box of what a selector names (a pseudo-element too: "dialog::backdrop"), or what lies at a spot
/// of the window and the colour shown there. So a model can check a colour, a blur or what covers what by asking,
/// rather than by reading the pixels of a picture itself. (The TypeScript's own script, word for word.)
const INSPECT: &str = include_str!("inspect.txt");

/// The one pixel of a 1×1 PNG (Chrome's own: 8 bits, RGB or RGBA). With a single pixel every filter leaves the bytes
/// as they are, so no filter needs undoing.
pub(super) fn pixel_of(png: &[u8]) -> Option<String> {
    let (mut at, mut kind, mut idat) = (8usize, 2u8, Vec::new());
    while at + 8 <= png.len() {
        let len = u32::from_be_bytes(png[at..at + 4].try_into().ok()?) as usize;
        let chunk = &png[at + 4..at + 8];
        let body = png.get(at + 8..at + 8 + len)?;
        if chunk == b"IHDR" {
            kind = *body.get(9)?;
        }
        if chunk == b"IDAT" {
            idat.extend_from_slice(body);
        }
        at += 12 + len;
    }
    let mut raw = Vec::new();
    flate2::read::ZlibDecoder::new(&idat[..]).read_to_end(&mut raw).ok()?;
    let (r, g, b) = (*raw.get(1)?, *raw.get(2)?, *raw.get(3)?);
    let a = if kind == 6 { *raw.get(4)? } else { 255 };
    let alpha = if a < 255 { format!(" alpha {a}") } else { String::new() };
    Some(format!("rgb({r}, {g}, {b}){alpha} (#{r:02x}{g:02x}{b:02x})"))
}

fn lines(styles: &Value) -> String {
    let all = styles.as_object().into_iter().flatten();
    let out = all.map(|(k, v)| format!("    {k}: {}", js::text(v))).collect::<Vec<_>>().join("\n");
    if out.is_empty() { "    (nothing but the usual values)".into() } else { out }
}

/// What a selector names, or what lies at a spot of the window and what colour shows there. `ask`: { selector, x, y,
/// props } as the model gave them.
pub async fn inspect(chat_id: &str, ask: &Value) -> Res<String> {
    let selector =
        if js::truthy(&ask["selector"]) { js::trim(&js::text(&ask["selector"])).to_string() } else { String::new() };
    let x = ask.get("x").map_or(f64::NAN, js::number);
    let y = ask.get("y").map_or(f64::NAN, js::number);
    let props: Vec<String> = ask["props"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|p| js::trim(&js::text(p)).to_string())
        .filter(|p| crate::re!(r"(?i)^(--)?[a-z][a-z0-9-]*$").is_match(&crate::code::policy::ci(p)))
        .take(20)
        .collect();
    let props = js::json(&props);
    let spot = x.is_finite() && y.is_finite();
    if selector.is_empty() && !spot {
        return Err(says(
            r#"Say what to look at: {"selector": ".card"} (its styles and box) or {"x": 640, "y": 400} (what lies there and the colour shown)."#,
        ));
    }
    with(chat_id, false, |b| async move {
        settle(&b, 1500).await;
        if !selector.is_empty() {
            let got = evaluate(&b, &format!("{INSPECT}({}, 0, 0, {props})", js::json(&selector)), 8000).await?;
            if js::truthy(&got["error"]) {
                return Ok(js::text(&got["error"]));
            }
            let count = js::number(&got["count"]);
            let (matches, first) = if count == 1.0 { (" matches", "") } else { ("s match", " (the first 3 shown)") };
            let first = if count > 3.0 { first } else { "" };
            let mut out = vec![format!("{} element{matches} {selector}{first}:", js::num(count))];
            for f in got["found"].as_array().into_iter().flatten() {
                let at = if js::truthy(&f["box"]) {
                    format!(" at {} (x,y w×h, in the window)", js::text(&f["box"]))
                } else {
                    String::new()
                };
                out.push(format!("  {}{at}\n{}", js::text(&f["what"]), lines(&f["styles"])));
            }
            return Ok(out.join("\n"));
        }
        let (w, h) = {
            let s = b.s.borrow();
            (s.width as f64, s.height as f64)
        };
        let px = js_round(x.max(0.0).min(w - 1.0));
        let py = js_round(y.max(0.0).min(h - 1.0));
        let got = evaluate(&b, &format!("{INSPECT}(\"\", {px}, {py}, {props})"), 8000).await?;
        let or0 = |v: &Value| if js::truthy(v) { js::number(v) } else { 0.0 };
        let clip = json!({ "x": px as f64 + or0(&got["sx"]), "y": py as f64 + or0(&got["sy"]), "width": 1, "height": 1, "scale": 1 });
        let shot = send(&b, "Page.captureScreenshot", json!({ "format": "png", "clip": clip }), 10_000).await;
        let colour = shot.and_then(|s| decode(&s)).ok().and_then(|png| pixel_of(&png));
        let colour = colour.unwrap_or_else(|| "(the colour couldn't be read)".into());
        let mut out = vec![format!("At {px},{py} the window shows {colour}."), "What lies there, topmost first:".into()];
        for f in got["stack"].as_array().into_iter().flatten() {
            out.push(format!("  {} at {}\n{}", js::text(&f["what"]), js::text(&f["box"]), lines(&f["styles"])));
        }
        Ok(out.join("\n"))
    })
    .await
}
