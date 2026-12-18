// Doing something on the page as a person would: clicking and scrolling (typing: typing.rs).
use super::open::{counts, evaluate, title_of, troubles};
use super::pages::stayed;
use super::protocol::{send, settle};
use super::session::with;
use super::state::{Browser, says, short};
use crate::base::{Res, js};
use serde_json::{Value, json};

/// Finds what to click or type into, in the page. (Plain script: the TypeScript's own, word for word.)
const FIND: &str = include_str!("find.txt");

/// What FIND answers for the text, the selector, and whether a field is wanted.
pub async fn find(b: &Browser, want: &str, sel: &str, field: bool) -> Res<Value> {
    evaluate(b, &format!("{FIND}({}, {}, {field})", js::json(&want), js::json(&sel)), 8000).await
}
/// `x.map(c => “c”).join(", ")`, each cut to `n` when given.
pub fn quoted(list: &Value, n: Option<usize>) -> String {
    let all = list.as_array().map(Vec::as_slice).unwrap_or_default();
    let one = |c: &Value| format!("“{}”", n.map_or_else(|| js::text(c), |n| short(&js::text(c), n)));
    all.iter().map(one).collect::<Vec<_>>().join(", ")
}
pub fn has_some(v: &Value) -> bool {
    v.as_array().is_some_and(|l| !l.is_empty())
}

/// Clicks what shows this text (the best match among what can be seen), or what a selector names.
pub async fn click(chat_id: &str, text: Option<&str>, selector: Option<&str>) -> Res<String> {
    let text = js::trim(text.unwrap_or("")).to_string();
    let selector = js::trim(selector.unwrap_or("")).to_string();
    if text.is_empty() && selector.is_empty() {
        return Err(says(r##"Say what to click: {"text": "Add"} (what's written on it) or {"selector": "#save"}."##));
    }
    with(chat_id, false, |b| async move {
        let hit = find(&b, &text, &selector, false).await?;
        if hit["error"] == "none" {
            let offers = if has_some(&hit["candidates"]) {
                format!("What can be clicked there: {}.", quoted(&hit["candidates"], Some(40)))
            } else {
                "Nothing on it looks clickable (browser_text shows what's written there).".into()
            };
            return Ok(format!("Nothing that can be seen on the page says “{}”. {offers}", short(&text, 60)));
        }
        if js::truthy(&hit["error"]) {
            return Ok(js::text(&hit["error"]));
        }
        let what = js::text(&hit["what"]);
        if js::truthy(&hit["disabled"]) {
            return Ok(format!("{what} is switched off (disabled): not clicked."));
        }
        let (before, was) = (counts(&b), b.url());
        let (x, y) = (hit["x"].clone(), hit["y"].clone());
        let mouse = |kind: &str| json!({ "type": kind, "x": x, "y": y, "button": "left", "clickCount": 1 });
        send(&b, "Input.dispatchMouseEvent", json!({ "type": "mouseMoved", "x": x, "y": y }), 10_000).await?;
        send(&b, "Input.dispatchMouseEvent", mouse("mousePressed"), 10_000).await?;
        send(&b, "Input.dispatchMouseEvent", mouse("mouseReleased"), 10_000).await?;
        settle(&b, 5000).await;
        let away = stayed(&b).await;
        if !away.is_empty() {
            return Ok(format!("Clicked {what}. {away}"));
        }
        let mut first = format!("Clicked {what}.");
        if js::truthy(&hit["covered"]) {
            let covered = js::text(&hit["covered"]);
            first += &format!(" Mind: {covered} lies on top of it at that spot, so the click went to that.");
        }
        if has_some(&hit["others"]) {
            let others = hit["others"].as_array().into_iter().flatten().map(js::text).collect::<Vec<_>>();
            first += &format!(
                " (Others that matched as well: {}; name it by a selector if this was the wrong one.)",
                others.join(", ")
            );
        }
        let now = b.url();
        let moved = if now != was {
            let t = title_of(&b).await;
            format!("The page is now {now}{}.", if t.is_empty() { String::new() } else { format!(": “{t}”") })
        } else {
            String::new()
        };
        let troubles = troubles(&b, if now != was { (0, 0) } else { before });
        Ok([first, moved, troubles].into_iter().filter(|l| !l.is_empty()).collect::<Vec<_>>().join("\n"))
    })
    .await
}

const SCROLL: &str = r#"(function (to) {
      const h = Math.max(document.documentElement.scrollHeight, document.body ? document.body.scrollHeight : 0);
      if (to === "top") scrollTo(0, 0); else if (to === "bottom") scrollTo(0, h);
      else if (typeof to === "number" || /^-?\d+(px)?$/.test(to)) scrollTo(0, parseInt(to, 10));
      else { let el = null; try { el = document.querySelector(to); } catch (e) { return { error: "That isn't a selector the page understands: " + to }; } if (!el) return { error: "Nothing on the page matches " + to + "." }; el.scrollIntoView({ block: "start" }); }
      return { y: Math.round(scrollY), h: h, view: innerHeight };
    })"#;

/// Scrolls: to the top, the bottom, a number of pixels from the top, or until what a selector names shows.
pub async fn scroll(chat_id: &str, to: &Value) -> Res<String> {
    let said = match to {
        Value::Number(_) => js::json(to),
        _ => js::json(&js::trim(&js::text(to))),
    };
    with(chat_id, false, |b| async move {
        let r = evaluate(&b, &format!("{SCROLL}({said})"), 8000).await?;
        if js::truthy(&r["error"]) {
            let error = js::text(&r["error"]);
            return Ok(format!(r#"{error} Scroll to "top", "bottom", a number of pixels, or a selector."#));
        }
        settle(&b, 2000).await;
        let (y, h, view) = (js::number(&r["y"]), js::number(&r["h"]), js::number(&r["view"]));
        Ok(if h <= view + 2.0 {
            "The whole page already shows in the window: there is nothing to scroll.".into()
        } else {
            format!(
                "Scrolled: the window now shows {}–{} of the page's {} px.",
                js::num(y),
                js::num(y + view),
                js::num(h)
            )
        })
    })
    .await
}
