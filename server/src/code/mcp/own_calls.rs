// The calls of the browser's and the loop's tools.
use super::common::{NamedPicture, Said, Token, refused};
use crate::base::*;
use crate::code::browser;
use base64::Engine;
use std::future::Future;

/// No call to the browser takes longer than this (each of its steps has its own limit besides).
async fn late<T>(work: impl Future<Output = Res<T>>) -> Res<T> {
    match tokio::time::timeout(std::time::Duration::from_secs(75), work).await {
        Ok(r) => r,
        Err(_) => Err(refused("The browser took too long. Try again, or open the page anew with browser_open.")),
    }
}
fn text_of(a: &Value, k: &str) -> String {
    if js::truthy(&a[k]) { js::text(&a[k]) } else { String::new() }
}

/// The browser's calls. None: not one of them.
async fn browser_call(t: &Token, name: &str, a: &Value) -> Res<Option<Said>> {
    let chat = t.chat_id.as_str();
    let text = |s: Res<String>| s.map(|s| Some(Said::Text(s)));
    match name {
        "browser_open" => text(late(browser::open(chat, &text_of(a, "url"))).await),
        "browser_click" => text(late(browser::click(chat, a["text"].as_str(), a["selector"].as_str())).await),
        "browser_type" => {
            let (selector, words) = (a["selector"].as_str().unwrap_or(""), a["text"].as_str().unwrap_or(""));
            text(late(browser::type_text(chat, selector, words, a["enter"] == Value::Bool(true))).await)
        }
        "browser_scroll" => text(late(browser::scroll(chat, &a["to"])).await),
        "browser_key" => text(late(browser::keys(chat, &text_of(a, "keys"), js::number(&a["hold"]))).await),
        "browser_drag" => text(late(browser::drag(chat, a)).await),
        "browser_text" => text(late(browser::text(chat)).await),
        "browser_console" => text(late(browser::console_of(chat)).await),
        "browser_viewport" => {
            text(late(browser::viewport(chat, js::number(&a["width"]), js::number(&a["height"]))).await)
        }
        "browser_inspect" => {
            let mut what = Map::new();
            for k in ["selector", "x", "y", "props"] {
                if !a[k].is_null() {
                    what.insert(k.into(), a[k].clone());
                }
            }
            text(late(browser::inspect(chat, &Value::Object(what))).await)
        }
        // (A change shown on the page: code/shown, for a model that's asked to.)
        "browser_confirm" => match crate::code::shown::shown_of(chat) {
            Some(shown) => text(late(crate::code::shown::confirm(&shown, chat, a)).await),
            None => Ok(None),
        },
        "browser_review" => match crate::code::shown::shown_of(chat) {
            Some(shown) => text(crate::code::shown::review(&shown, chat, a, &t.stop).await),
            None => Ok(None),
        },
        "browser_screenshot" => screenshot(t, a["full"] == Value::Bool(true)).await.map(Some),
        _ => Ok(None),
    }
}

/// A picture of the page: kept for the round (and for the step to show), and given to the model.
async fn screenshot(t: &Token, full: bool) -> Res<Said> {
    let shot = late(browser::screenshot(&t.chat_id, full)).await?;
    // (Kept for the round, and for the step in the chat to show: served at /api/loop/<chat>/shot/<name>.)
    let named = if shot.title.is_empty() { &shot.url } else { &shot.title };
    let kept = crate::loops::loop_shot(
        &t.chat_id,
        &shot.png,
        &format!("{named}{}", if full { " (the whole page)" } else { "" }),
    );
    let data = base64::engine::general_purpose::STANDARD.encode(&shot.image);
    let shown = crate::code::shown::shown_of(&t.chat_id);
    let hint = shown.and_then(|s| s.saw(crate::shared::types::Picture { kind: shot.mime.into(), data: data.clone() }));
    // (Handed over first, and the answer held back a moment: the harness takes in what waits for the model when a
    // tool has answered, so the picture is there by then and reaches the model together with this answer.)
    if let Some(apart) = &t.apart {
        let name = if kept.is_empty() { "the picture".to_string() } else { kept.clone() };
        apart(NamedPicture { name, data: data.clone(), kind: shot.mime.to_string() });
        sleep(400).await;
    }
    let title = if shot.title.is_empty() { String::new() } else { format!("“{}” ", shot.title) };
    let mut blocks = vec![json!({
        "type": "text",
        "text": format!(
            "A picture of {title}({}): {}.{}{}",
            shot.url,
            shot.note,
            if kept.is_empty() { String::new() } else { format!(" (kept as {kept})") },
            if t.apart.is_some() { " The picture itself comes with this answer, as a message from the app." } else { "" }
        ),
    })];
    if t.apart.is_none() {
        blocks.push(json!({ "type": "image", "data": data, "mimeType": shot.mime }));
    }
    if !shot.look.is_empty() {
        blocks.push(json!({
            "type": "text",
            "text": format!("Measured on the page (this holds whether or not you can see the picture):\n{}", shot.look),
        }));
    }
    if let Some(hint) = hint {
        blocks.push(json!({ "type": "text", "text": hint }));
    }
    Ok(Said::Blocks(blocks))
}

/// The loop's calls. None: not one of them.
fn loop_call(t: &Token, name: &str, a: &Value) -> Res<Option<Said>> {
    let chat = t.chat_id.as_str();
    let in_loop = crate::store::chat_info(chat).is_some_and(|c| c.loop_status.is_some());
    if crate::loops::loop_list_text(chat).is_empty() && !in_loop {
        return Err(refused("This chat isn't in Keep going: there is no checklist to note anything on."));
    }
    let said = match name {
        "loop_note" => {
            let text = js::trim(&text_of(a, "text")).to_string();
            if text.is_empty() {
                return Err(refused("Say what to note (text)."));
            }
            let question = a["kind"] == "question";
            crate::loops::loop_note(chat, question, &text);
            let more = if question { " for the person to answer at the end" } else { "" };
            format!("Noted{more}. Go on with the work; don't wait for an answer.")
        }
        "loop_item" => {
            let done = a["done"] == Value::Bool(true) || a["done"] == "true";
            let id = if a["id"].is_null() { String::new() } else { js::text(&a["id"]) };
            let Some(item) = crate::loops::loop_item(chat, js::trim(&id), done, &text_of(a, "evidence")) else {
                let list = crate::loops::loop_list_text(chat);
                return Err(refused(format!(
                    "There is no item \"{}\" on the checklist. The list:\n{}",
                    js::cut(&id, 40),
                    if list.is_empty() { "(empty)" } else { &list }
                )));
            };
            format!(
                "Noted for “{item}”: you say it's {}. The checks and the judge decide after this round.\n\nThe checklist now:\n{}",
                if done { "met" } else { "not met yet" },
                crate::loops::loop_list_text(chat)
            )
        }
        "loop_done" => {
            crate::loops::loop_says_done(chat, &text_of(a, "summary"));
            "Noted: you say everything is met. End your turn now with one or two sentences on what you did; the checks and the judge look next.".into()
        }
        _ => return Ok(None),
    };
    Ok(Some(Said::Text(said)))
}

/// The browser's and the loop's tools. None: not one of them.
pub async fn own_call(t: &Token, name: &str, a: &Value) -> Res<Option<Said>> {
    if name.starts_with("browser_") {
        return browser_call(t, name, a).await.map_err(|e| {
            if e.is("BrowserSays") || e.is("Refused") {
                return refused(e.message);
            }
            // (Not something the model did: said so, so it doesn't go after the browser itself.)
            refused(format!(
                "The browser couldn't do that: {}. That's on Archmarshal's side, not in your page. Open the page anew with browser_open; if that fails as well, don't try again and don't end browser processes: check your work another way (curl, the build, the tests) and tell the user.",
                e.message
            ))
        });
    }
    if name == "build_brief" {
        let Some(shown) = crate::code::shown::shown_of(&t.chat_id) else { return Ok(None) };
        return crate::code::shown::brief(&shown, a, &t.stop).await.map(|s| Some(Said::Text(s)));
    }
    if name.starts_with("loop_") {
        return loop_call(t, name, a);
    }
    Ok(None)
}
