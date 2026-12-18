// browser_confirm: the model says what its change must look like on the open page, and the app checks it there.
// Nothing counts but the app's yes; a no says what to do about it.
use super::claim::{Claim, beside_the_point};
use super::files::{Sort, how_to_open};
use super::state::{Shown, TRIES};
use crate::base::*;
use crate::code::browser;

/// How an answer starts that isn't a yes (the step in the chat says so too: harness/turn/done.rs).
pub const NOT_YET: &str = "Not confirmed";

pub fn confirm_tool() -> Value {
    let s = |d: &str| json!({ "type": "string", "description": d });
    json!({
        "name": "browser_confirm",
        "description": "Shows that your change works: say what must be true on the open page now, and the app checks it there. Call it after browser_open and after clicking to the place where the change shows. Only its yes counts as checked. Name what your change is about, not something that was there before. Examples: {\"selector\": \".record\", \"text\": \"Loading\"}, {\"selector\": \".card\", \"style\": {\"background-color\": \"#222\"}}, {\"text\": \"Old button\", \"gone\": true, \"beside\": \"Save\"}. If the page can't be opened here: {\"cannot\": \"why\"}. If nobody could see the change on a page: {\"nothing_to_see\": \"why\"}.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "selector": s("A CSS selector of the element you changed."),
                "text": s("Words it must show now."),
                "style": {
                    "type": "object",
                    "additionalProperties": { "type": "string" },
                    "description": "CSS properties it must have now, with their values: {\"color\": \"red\"}.",
                },
                "gone": { "type": "boolean", "description": "true: what selector or text names must not be on the page any more." },
                "beside": s("With gone: words that still stand where it was."),
                "cannot": s("Only when you tried and the page can't be opened here: why."),
                "nothing_to_see": s("Only when the change shows nowhere on a page: why."),
            },
        },
    })
}

/// The call, and what the model is told.
pub async fn confirm(shown: &Shown, chat: &str, a: &Value) -> Res<String> {
    let changed = shown.changed();
    if changed.is_empty() {
        return Ok(format!(
            "{NOT_YET}: you haven't changed anything yet that shows on a page. Make the change first (with Edit or Write), then open the page and confirm it."
        ));
    }
    if shown.s.borrow().settled {
        return Ok(format!("{NOT_YET}, and no more tries this turn. Answer now, and say that it isn't confirmed."));
    }
    for key in ["cannot", "nothing_to_see"] {
        if js::truthy(&a[key]) {
            return Ok(excused(shown, &js::one_line(&js::text(&a[key])), key == "cannot"));
        }
    }
    if !shown.s.borrow().opened {
        return Ok(format!(
            "{NOT_YET}: the page wasn't opened since your last change, so it may show the old one. Open it with browser_open, go to the place again, then confirm."
        ));
    }
    let claim = Claim::read(a);
    if let Some(why) = beside_the_point(&claim, &changed) {
        return Ok(failed(shown, &why));
    }
    let names = Shown::names(&changed);
    let mut ask = claim.to_json();
    ask["names"] = json!(names);
    let got = browser::confirm(chat, &ask).await?;
    let old = got["loaded"] == Value::Bool(true) && !names.is_empty() && js::number(&got["named"]) == 0.0;
    let stale = "This page has nothing of your change in it: it runs an older build, or another copy of the project. Build again if the project is built. Then start a server of your own from this folder on a free port, open that one, and go to the place again. Leave the other server and any other copy as they are: don't look for them and don't change them.";
    if got["ok"] != Value::Bool(true) {
        let why = js::text(&got["why"]);
        return Ok(failed(shown, &if old { format!("{stale} ({why})") } else { why }));
    }
    if old {
        return Ok(failed(shown, stale));
    }
    shown.s.borrow_mut().confirmed = true;
    let errors = got["errors"].as_array().map_or(&[][..], |e| &e[..]);
    let errors: Vec<String> = errors.iter().take(5).map(|e| format!("\n- {}", js::text(e))).collect();
    let more = if errors.is_empty() {
        String::new()
    } else {
        format!(
            "\nBut the page reported errors; if your change caused one, mend it and confirm again:{}",
            errors.concat()
        )
    };
    let shot = got["shot"].as_str().map_or(String::new(), |n| format!(" (kept as {n})"));
    Ok(format!(
        "Confirmed at {}: {}.{shot}{more}\nNow end what you started for it (TaskStop), then answer briefly: what you changed, and what was confirmed there.",
        js::text(&got["url"]),
        js::text(&got["seen"]),
    ))
}

/// A try that came to nothing: counted, and after the last one the turn may end without it.
fn failed(shown: &Shown, why: &str) -> String {
    let mut s = shown.s.borrow_mut();
    s.fails += 1;
    if s.fails < TRIES {
        return format!("{NOT_YET}: {why}");
    }
    s.settled = true;
    format!(
        "{NOT_YET}: {why}\nThat was the last of {TRIES} tries. Stop here: end what you started (TaskStop), and tell the user plainly what you changed, that you couldn't confirm it on the page, and what you saw instead. Don't say it works."
    )
}
/// It says it can't be shown, or that there's nothing to see: taken once it has tried, or when it insists.
fn excused(shown: &Shown, why: &str, cannot: bool) -> String {
    let changed = shown.changed();
    let words = Shown::words(&changed);
    let mut s = shown.s.borrow_mut();
    s.excuses += 1;
    if s.excuses < 2 && cannot && !s.tried {
        return format!(
            "{NOT_YET}: you haven't tried yet. {} Open the page with browser_open. If that fails, say so here again.",
            how_to_open(&shown.folder)
        );
    }
    let styles = changed.iter().any(|c| c.sort == Sort::Style);
    if s.excuses < 2 && !cannot && (styles || !words.is_empty()) {
        let what = if words.is_empty() { "styles".into() } else { format!("“{}”", words.join("”, “")) };
        return format!(
            "{NOT_YET}: your change has something a person sees ({what}). Open the page, go there and confirm it. If it really shows nowhere, say so here again."
        );
    }
    s.settled = true;
    let what = if cannot { "it couldn't be checked on the page, and why" } else { "nothing of it shows on a page" };
    format!("{NOT_YET}, noted: {}. Answer now, and tell the user that {what}. Don't say it works.", js::cut(why, 200))
}
