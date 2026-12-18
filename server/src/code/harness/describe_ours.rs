// The steps of Archmarshal's own tools (code/mcp), each with its label in the tense it's in (0, 1, 2: describe.rs).
use super::common::{OURS, cut, short};
use super::describe::Tense;
use crate::base::*;
use crate::shared::code::{CodeStep, StepKind};

/// Archmarshal's own chat tools that keep the look they had as the project's chat tools (an agent's step).
const CHATTING: &[&str] = &["chat_start", "chat_send", "chat_read", "chats_list"];
/// The other chats' steps, in the three tenses.
fn chat_words(name: &str) -> Option<[&'static str; 3]> {
    Some(match name {
        "chat_start" => ["Start a chat", "Starting a chat", "Started a chat"],
        "chat_send" => ["Send a message to", "Sending a message to", "Sent a message to"],
        "chat_read" => ["Read the answer of", "Reading the answer of", "Read the answer of"],
        "chats_list" => ["Look for chats", "Looking for chats", "Looked for chats"],
        "models_list" => ["Look at the models", "Looking at the models", "Looked at the models"],
        _ => return None,
    })
}
fn tense_of(t: usize) -> Tense {
    [Tense::Will, Tense::Doing, Tense::Done][t.min(2)]
}

/// Where a browser call goes, as its label says it: a file by its name, a page without its "http://".
fn where_of(url: &str) -> String {
    let file = re!(r"^[a-zA-Z]:[\\/]").is_match(url)
        || re!(r"(?i)^file:").is_match(url)
        || (!re!(r"(?i)^[a-z][a-z0-9+.-]*://").is_match(url)
            && !re!(r"(?i)^(localhost|\d+\.\d+\.\d+\.\d+)(:|/|$)").is_match(url)
            && re!(r"[\\/.]").is_match(url)
            && !re!(r":\d+").is_match(url));
    if file {
        let last = url.rsplit(['\\', '/']).next().filter(|l| !l.is_empty()).unwrap_or(url);
        // (A name that can't be decoded: as written.)
        return js::decode(last).unwrap_or_else(|| last.to_string());
    }
    let full = if re!(r"(?i)^[a-z][a-z0-9+.-]*:").is_match(url) { url.to_string() } else { format!("http://{url}") };
    match url::Url::parse(&full) {
        Ok(u) if u.host_str().is_some() => {
            let host = match u.port() {
                Some(p) => format!("{}:{p}", u.host_str().unwrap_or("")),
                None => u.host_str().unwrap_or("").to_string(),
            };
            format!("{host}{}", if u.path() == "/" { "" } else { u.path() })
        }
        _ => url.to_string(),
    }
}

/// Fills the step of a call of one of Archmarshal's own tools (`tool` starts with OURS).
pub fn describe_ours(step: &mut CodeStep, tool: &str, i: &Value, t: usize) {
    let name = &tool[OURS.len()..];
    let truthy = |k: &str| js::truthy(&i[k]);
    if let Some(name) = name.strip_prefix("browser_") {
        // The chat's own browser (code/browser).
        step.kind = StepKind::Web;
        let q = |s: &Value, n: usize| format!("“{}”", short(&js::text(s), n));
        let url = i["url"].as_str().unwrap_or("");
        let where_ = where_of(url);
        let at = short(if where_.is_empty() { "a page" } else { &where_ }, 60);
        let three = |v: [&str; 3], f: &dyn Fn(&str) -> String| f(v[t]);
        let whole = if i["full"] == Value::Bool(true) { "whole " } else { "" };
        let label = match name {
            "open" => Some(three(["Open", "Opening", "Opened"], &|v| format!("{v} {at}"))),
            "screenshot" => Some(three(["Take", "Taking", "Took"], &|v| format!("{v} a picture of the {whole}page"))),
            "click" => Some(three(["Click", "Clicking", "Clicked"], &|v| match () {
                () if truthy("text") => format!("{v} {}", q(&i["text"], 40)),
                () if truthy("selector") => format!("{v} {}", short(&js::text(&i["selector"]), 40)),
                () => format!("{v} something"),
            })),
            "type" => Some(three(["Type", "Typing", "Typed"], &|v| {
                let field = if truthy("selector") { js::text(&i["selector"]) } else { "a field".into() };
                format!("{v} {} into {}", q(&i["text"], 30), short(&field, 30))
            })),
            "scroll" => Some(three(["Scroll", "Scrolling", "Scrolled"], &|v| {
                let to = if i["to"].is_null() { "…".into() } else { js::text(&i["to"]) };
                format!("{v} the page to {}", short(&to, 30))
            })),
            "key" => Some(three(["Press", "Pressing", "Pressed"], &|v| format!("{v} {}", q(&i["keys"], 40)))),
            "drag" => Some(three(["Drag", "Dragging", "Dragged"], &|v| format!("{v} on the page"))),
            "confirm" => Some(three(["Check", "Checking", "Checked"], &|v| {
                let k = if truthy("text") { "text" } else { "selector" };
                format!("{v} the page for {}", q(&i[k], 50))
            })),
            "review" => Some(three(["Have", "Having", "Had"], &|v| format!("{v} it reviewed with fresh eyes"))),
            "text" => Some(["Read the page", "Reading the page", "Read the page"][t].to_string()),
            "console" => Some(three(["Look", "Looking", "Looked"], &|v| format!("{v} at the page's console"))),
            "viewport" => Some(three(["Set", "Setting", "Set"], &|v| {
                let n = |k: &str| {
                    let x = js::number(&i[k]);
                    if x == 0.0 || x.is_nan() { "?".into() } else { js::num(x) }
                };
                format!("{v} the browser's window to {}×{}", n("width"), n("height"))
            })),
            _ => None,
        };
        step.label = label.filter(|l| !l.is_empty()).unwrap_or_else(|| name.to_string());
        if !url.is_empty() {
            step.command = Some(url.to_string());
        }
    } else if name == "deep_research" || name == "build_brief" {
        let web = ["Research on the web", "Researching on the web", "Researched on the web"];
        let brief = ["Have its brief challenged", "Having its brief challenged", "Had its brief challenged"];
        step.label = if name == "build_brief" { brief } else { web }[t].into();
    } else if let Some(name) = name.strip_prefix("loop_") {
        // Keep going (shared/loops): what the builder tells the loop.
        step.kind = StepKind::Other;
        let said = &i[match name {
            "note" => "text",
            "item" => "evidence",
            _ => "summary",
        }];
        let done = t == 2;
        step.label = match name {
            "note" => {
                let what = if i["kind"] == "question" { "a question for you" } else { "an assumption" };
                format!("{} {what}", if done { "Noted" } else { "Noting" })
            }
            "item" => {
                let ticked = i["done"] == Value::Bool(true) || i["done"] == "true";
                let what = match (ticked, done) {
                    (true, true) => "Ticked",
                    (true, false) => "Ticking",
                    (false, true) => "Not met yet",
                    (false, false) => "Marking as not met",
                };
                // (`_item`: the item's own words, known once the call came back.)
                let item = if truthy("_item") {
                    js::text(&i["_item"])
                } else {
                    format!("item {}", if i["id"].is_null() { "?".into() } else { js::text(&i["id"]) })
                };
                format!("{what}: {}", short(&item, 70))
            }
            "done" => (if done { "Says it's done" } else { "Saying it's done" }).into(),
            _ => name.into(),
        };
        if let Some(s) = said.as_str().filter(|s| !s.is_empty()) {
            step.command = Some(cut(s, 4000));
        }
    } else if let Some(label) =
        (!CHATTING.contains(&name)).then(|| crate::own::own_label(name, i.as_object(), tense_of(t))).flatten()
    {
        // Archmarshal's own tools (own/tools). (While one asks, its question is `ask`: ask_step.)
        step.kind = StepKind::Other;
        step.label = label;
    } else {
        // The other chats (own/chats, which code chats had first): seen, messaged, started, shown as before.
        step.kind = StepKind::Agent;
        let chat = i["chat"].as_str().filter(|c| !c.is_empty());
        let title = chat.map_or(String::new(), |c| {
            let info = crate::store::chat_info(c).map(|x| x.title.clone()).filter(|x| !x.is_empty());
            short(&info.unwrap_or_else(|| c.to_string()), 50)
        });
        let waits = i["wait"] == Value::Bool(true) && t == 1;
        let title_or = if title.is_empty() { "a chat".to_string() } else { title };
        step.label = match chat_words(name) {
            None => name.to_string(),
            Some(w) => match name {
                "chat_start" => format!(
                    "{}{}{}",
                    w[t],
                    i["title"]
                        .as_str()
                        .filter(|s| !s.is_empty())
                        .map_or(String::new(), |s| format!(": {}", short(s, 50))),
                    if waits { " (waiting for it)" } else { "" }
                ),
                "chat_send" => format!("{} {title_or}{}", w[t], if waits { " (waiting for its answer)" } else { "" }),
                "chat_read" => format!("{} {title_or}", w[t]),
                _ => w[t].to_string(),
            },
        };
        let said = match name {
            "chat_start" => Some(if i["message"].is_null() { &i["task"] } else { &i["message"] }),
            "chat_send" => Some(&i["message"]),
            _ => None,
        };
        if let Some(s) = said.and_then(Value::as_str).filter(|s| !s.is_empty()) {
            step.command = Some(cut(s, 4000));
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn where_a_page_is() {
        let w = super::where_of;
        assert_eq!(w("http://localhost:5173/"), "localhost:5173");
        assert_eq!(w("localhost:3000/a/b"), "localhost:3000/a/b");
        assert_eq!(w(r"C:\x\My%20page.html"), "My page.html");
        assert_eq!(w("dist/index.html"), "index.html");
        assert_eq!(w("https://www.example.com"), "www.example.com");
        assert_eq!(w("bad%zz.html"), "bad%zz.html");
    }
}
