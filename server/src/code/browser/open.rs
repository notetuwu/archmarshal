// Opening a page and saying how that went (its title, what the server answered, the console's errors).
use super::pages::address_of;
use super::protocol::{send, settle};
use super::session::with;
use super::state::{Browser, OPENED, short};
use crate::base::{Fail, Res, js, sleep};
use serde_json::{Value, json};
use tokio::sync::oneshot;

pub async fn evaluate(b: &Browser, expression: &str, ms: u64) -> Res<Value> {
    let ask = json!({ "expression": expression, "returnByValue": true, "awaitPromise": true });
    let mut r = send(b, "Runtime.evaluate", ask, ms).await?;
    let d = &r["exceptionDetails"];
    if js::truthy(d) {
        let why = [&d["exception"]["description"], &d["text"]].into_iter().find(|v| js::truthy(v));
        let why = why.map_or_else(|| "The page's script failed".to_string(), js::text);
        return Err(Fail::new(why.split('\n').next().unwrap_or("")));
    }
    Ok(r["result"]["value"].take())
}
pub async fn title_of(b: &Browser) -> String {
    match evaluate(b, "document.title", 3000).await {
        Ok(t) => short(&if js::truthy(&t) { js::text(&t) } else { String::new() }, 120),
        Err(_) => String::new(),
    }
}
/// What went wrong on the page since it opened (from these counts on), as lines for the model ("" when nothing did).
pub fn troubles(b: &Browser, from: (usize, usize)) -> String {
    let (errors, failed, dialogs) = {
        let mut s = b.s.borrow_mut();
        let errors = s.errors.get(from.0..).unwrap_or_default().to_vec();
        let failed = s.failed.get(from.1..).unwrap_or_default().to_vec();
        (errors, failed, std::mem::take(&mut s.dialogs))
    };
    let list = |l: &[String]| l.iter().map(|e| format!("- {e}")).collect::<Vec<_>>().join("\n");
    let mut out = Vec::new();
    if !errors.is_empty() {
        let more = if errors.len() > 12 {
            format!("\n- … and {} more (browser_console shows all)", errors.len() - 12)
        } else {
            String::new()
        };
        out.push(format!("Console errors ({}):\n{}{more}", errors.len(), list(&errors[..errors.len().min(12)])));
    }
    if !failed.is_empty() {
        let more = if failed.len() > 10 { format!("\n- … and {} more", failed.len() - 10) } else { String::new() };
        out.push(format!("Requests that failed ({}):\n{}{more}", failed.len(), list(&failed[..failed.len().min(10)])));
    }
    if !dialogs.is_empty() {
        let what = if dialogs.len() == 1 { "a message" } else { "messages" };
        out.push(format!("The page put up {what} (answered with OK):\n{}", list(&dialogs)));
    }
    out.join("\n")
}
/// How far the page's errors go now, for `troubles` to tell only what came after.
pub fn counts(b: &Browser) -> (usize, usize) {
    let s = b.s.borrow();
    (s.errors.len(), s.failed.len())
}

pub struct Opened {
    pub url: String,
    pub title: String,
    pub status: i64,
    pub ms: i64,
    pub loaded: bool,
    pub why: String,
    pub errors: Vec<String>,
    pub failed: Vec<String>,
}

pub async fn open_in(b: &Browser, url: &str) -> Res<Opened> {
    let t0 = js::now();
    let (tx, loaded) = oneshot::channel();
    {
        let mut s = b.s.borrow_mut();
        s.errors.clear();
        s.logged.clear();
        s.failed.clear();
        s.dialogs.clear();
        s.status = 0;
        s.doc.clear();
        s.loading.clear();
        s.on_load = Some(tx);
    }
    let nav = send(b, "Page.navigate", json!({ "url": url }), 15_000).await?;
    // (An address that differs from the open page's only after its "#" loads nothing anew, and the files as they
    // were stay: the page is loaded again.)
    if !js::truthy(&nav["loaderId"]) && !js::truthy(&nav["errorText"]) {
        let _ = send(b, "Page.reload", json!({}), 15_000).await;
    }
    let mut why = String::new();
    if js::truthy(&nav["errorText"]) {
        let e = js::text(&nav["errorText"]);
        why = if e.contains("CONNECTION_REFUSED") {
            "nothing answers at that address (is the server started, and on that port?)".into()
        } else if e.contains("NAME_NOT_RESOLVED") {
            "that name isn't known".into()
        } else if e.contains("FILE_NOT_FOUND") {
            "there is no such file".into()
        } else if e.contains("ABORTED") {
            String::new()
        } else {
            e.strip_prefix("net::ERR_").unwrap_or(&e).to_lowercase().replace('_', " ")
        };
    }
    if why.is_empty() {
        let late = tokio::select! {
            r = loaded => r.is_err(),
            _ = sleep(15_000) => true,
        };
        if late {
            why = "it was still loading after 15 seconds (shown as far as it got)".into();
        }
        settle(b, 5000).await;
    }
    b.s.borrow_mut().on_load = None;
    let failed_to_load = !why.is_empty() && !why.contains("still loading");
    let title = if failed_to_load { String::new() } else { title_of(b).await };
    let s = b.s.borrow();
    Ok(Opened {
        url: if s.url.is_empty() { url.to_string() } else { s.url.clone() },
        title,
        status: s.status,
        ms: js::now() - t0,
        loaded: !failed_to_load,
        why,
        errors: s.errors.clone(),
        failed: s.failed.clone(),
    })
}

/// Opens a page and says how that went.
pub async fn open(chat_id: &str, said: &str) -> Res<String> {
    let url = address_of(chat_id, said)?;
    let id = chat_id.to_string();
    with(chat_id, true, |b| async move {
        let r = open_in(&b, &url).await?;
        if r.loaded && r.status < 400 {
            OPENED.with_borrow_mut(|o| {
                let list = o.entry(id).or_default();
                list.retain(|u| *u != url);
                list.insert(0, url.clone());
                list.truncate(8);
            });
        }
        if !r.loaded {
            return Ok(format!("The page didn't open: {}.", r.why));
        }
        let bad = r.status >= 400;
        let title = if r.title.is_empty() { String::new() } else { format!(": “{}”", r.title) };
        let answered = if bad {
            format!("The server answered {} (an error page).", r.status)
        } else if r.status != 0 && !crate::re!(r"(?i)^file:").is_match(&crate::code::policy::ci(&r.url)) {
            format!("The server answered {}; it", r.status)
        } else {
            "It".into()
        };
        let took = if bad {
            String::new()
        } else {
            let why = if r.why.is_empty() { String::new() } else { format!(" ({})", r.why) };
            format!(" loaded in {} ms{why}.", r.ms)
        };
        let troubles = troubles(&b, (0, 0));
        Ok([
            format!("Opened {}{title}. {answered}{took}", r.url),
            if troubles.is_empty() { "No errors in its console, and no request failed.".into() } else { troubles },
            "Take a picture with browser_screenshot to see it, or read it with browser_text.".into(),
        ]
        .join("\n"))
    })
    .await
}
