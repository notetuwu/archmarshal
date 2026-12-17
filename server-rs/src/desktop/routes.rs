// GET /api/desktop: whether this is the installed app's window, whose links go to the default browser.
// POST /api/desktop/window: a second start asks the running one to open its window.
// POST /api/desktop/open { url }: the installed window's link, opened in the default browser (where the person's
// accounts are signed in), not in a pop-up of the window's own Edge profile. Only this computer's own page asks.
use super::{open_in_browser, open_window, packaged};
use crate::base::{Handled, Rc, Req, Value, js, json, reply};

/// An address that may go to the default browser: http or https only, written out whole (never a file or a program).
pub fn outside_link(u: Option<&Value>) -> Option<String> {
    let u = u?.as_str().filter(|u| js::len(u) <= 30_000)?;
    let x = url::Url::parse(u).ok()?;
    matches!(x.scheme(), "http" | "https").then(|| x.to_string())
}
fn error(status: u16, message: &str) -> Handled {
    reply::reply(status, &json!({ "error": message }))
}

pub async fn handle_desktop(req: &Rc<Req>, local: bool) -> Handled {
    let (method, p) = (req.method(), req.path());
    if p == "/api/desktop" && method == "GET" {
        return reply::reply(200, &json!({ "packaged": packaged() }));
    }
    if p == "/api/desktop/open" && method == "POST" {
        let b = req.json().await?;
        let url = outside_link(b.get("url"));
        if !packaged() || !local {
            return error(400, "Only the installed app's window opens links this way.");
        }
        let Some(url) = url else { return error(400, "Only http and https links.") };
        return match open_in_browser(&url).await {
            Ok(()) => reply::reply(200, &json!({ "ok": true })),
            Err(e) => {
                eprintln!("A link couldn't be opened: {}", e.message);
                error(500, &e.message)
            }
        };
    }
    if p == "/api/desktop/window" && method == "POST" {
        if !packaged() {
            return error(400, "Only the installed app has a window of its own.");
        }
        open_window();
        return reply::reply(200, &json!({ "ok": true }));
    }
    Ok(None)
}
