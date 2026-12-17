// Typing into a field of the page (a selector, or the field's label or placeholder), in place of what was in it; in a
// drop-down, picking that choice.
use super::act::{find, has_some, quoted};
use super::open::{counts, evaluate, troubles};
use super::pages::stayed;
use super::protocol::{send, settle};
use super::session::with;
use super::state::short;
use crate::base::{Res, js};
use serde_json::json;

const PICK: &str = r#"(function (q) { const el = window.__amField, o = [...el.options].find((o) => o.text.trim().toLowerCase() === q || o.value.toLowerCase() === q) || [...el.options].find((o) => o.text.toLowerCase().includes(q)); if (!o) return { options: [...el.options].map((o) => o.text.trim()).slice(0, 30) }; el.value = o.value; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); return { picked: o.text.trim() }; })"#;

pub async fn type_text(chat_id: &str, selector: &str, text: &str, enter: bool) -> Res<String> {
    let selector = js::trim(selector).to_string();
    let text = text.to_string();
    with(chat_id, false, |b| async move {
        let hit = find(&b, "", &selector, true).await?;
        if hit["error"] == "none" {
            let fields = if has_some(&hit["candidates"]) {
                format!("The fields there: {}.", quoted(&hit["candidates"], None))
            } else {
                "There are no fields on it.".into()
            };
            return Ok(format!("No field on the page matches “{}”. {fields}", short(&selector, 60)));
        }
        if js::truthy(&hit["error"]) {
            return Ok(js::text(&hit["error"]));
        }
        let what = js::text(&hit["what"]);
        if js::truthy(&hit["disabled"]) {
            return Ok(format!("{what} is switched off (disabled): nothing typed."));
        }
        let (before, was) = (counts(&b), b.url());
        let kind = js::text(&hit["kind"]);
        if kind == "select" {
            let q = js::trim(&text).to_lowercase();
            let picked = evaluate(&b, &format!("{PICK}({})", js::json(&q)), 8000).await?;
            if !js::truthy(&picked["picked"]) {
                let choices = quoted(&picked["options"], None);
                return Ok(format!("{what} has no choice “{}”. Its choices: {choices}.", short(&text, 60)));
            }
            settle(&b, 5000).await;
            let said = format!("Picked “{}” in {what}.", js::text(&picked["picked"]));
            let troubles = troubles(&b, before);
            return Ok(if troubles.is_empty() { said } else { format!("{said}\n{troubles}") });
        }
        if kind != "text" && kind != "editable" {
            let instead = if crate::re!(r"checkbox|radio|button|submit").is_match(&kind) {
                ": click it instead (browser_click)"
            } else {
                ""
            };
            return Ok(format!("{what} isn't a field to type into{instead}."));
        }
        if !text.is_empty() {
            send(&b, "Input.insertText", json!({ "text": text }), 10_000).await?;
        } else if js::truthy(&hit["had"]) {
            for kind in ["keyDown", "keyUp"] {
                let key = json!({ "type": kind, "key": "Delete", "code": "Delete", "windowsVirtualKeyCode": 46 });
                send(&b, "Input.dispatchKeyEvent", key, 10_000).await?;
            }
        }
        if enter {
            let key = |kind: &str| {
                let mut k = json!({ "type": kind, "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13, "nativeVirtualKeyCode": 13 });
                if kind == "keyDown" {
                    k["text"] = "\r".into();
                    k["unmodifiedText"] = "\r".into();
                }
                k
            };
            send(&b, "Input.dispatchKeyEvent", key("keyDown"), 10_000).await?;
            send(&b, "Input.dispatchKeyEvent", key("keyUp"), 10_000).await?;
        }
        settle(&b, 5000).await;
        let away = stayed(&b).await;
        if !away.is_empty() {
            return Ok(format!("Typed into {what}. {away}"));
        }
        let field = crate::re!(r" “.*”$").replace(&what, "");
        let pressed = if enter { " and pressed Enter" } else { "" };
        let now = b.url();
        let moved = if now != was { format!("The page is now {now}.") } else { String::new() };
        let troubles = troubles(&b, if now != was { (0, 0) } else { before });
        let first = format!("Typed “{}” into {field}{pressed}.", short(&text, 80));
        Ok([first, moved, troubles].into_iter().filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n"))
    })
    .await
}
