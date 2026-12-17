// Calling an added app's tool over HTTP: progress lines as they come, then the result, which is read as the protocol
// says (a card cleaned of what isn't one).
use super::RunContext;
use crate::app_share::headers_for;
use crate::base::*;
use crate::shared::protocol::{Card, ToolResult};
use futures_util::StreamExt;

/// `typeof v === "string" ? v.slice(0, max) : ""`
pub(super) fn text(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => js::cut(s, max).to_string(),
        _ => String::new(),
    }
}
/// A card as an app sent it, cut to what a card can be (an app can't make the chat's file grow without bound).
fn clean_card(c: Option<&Value>) -> Option<Card> {
    let c = c.filter(|c| c.is_object())?;
    let title = text(c.get("title"), 300);
    if title.is_empty() {
        return None;
    }
    if js::len(&js::json(c)) > 400_000 {
        let v = json!({ "title": title, "text": "(This card was too large to show.)" });
        return serde_json::from_value(v).ok();
    }
    // (Kept as it was sent, also where a part isn't what a card's part would be.)
    serde_json::from_value(c.clone()).ok().or_else(|| {
        let mut rest = c.as_object().cloned().unwrap_or_default();
        let title = rest.shift_remove("title").and_then(|t| t.as_str().map(String::from)).unwrap_or_default();
        Some(Card { title, rest, ..Card::default() })
    })
}
pub(crate) fn clean_result(r: &Value) -> ToolResult {
    let card = clean_card(r.get("card"));
    let t = text(r.get("text"), 60_000);
    ToolResult {
        text: if t.is_empty() { "(The tool said nothing.)".into() } else { t },
        card,
        open: r.get("open").cloned(),
    }
}

/// Runs one of an added app's tools: its progress lines go to the chat as they come, its result comes back.
pub(super) async fn call(
    url: &str,
    app_name: &str,
    tool: &str,
    args: Map<String, Value>,
    ctx: &RunContext,
) -> Res<ToolResult> {
    let signal = &ctx.signal;
    let mut r = client::http()
        .post(format!("{url}/api/portal/tools/{tool}"))
        .header("content-type", "application/json")
        .body(js::json(&json!({ "args": args, "context": ctx.context })));
    for (k, v) in headers_for(url) {
        r = r.header(k, v);
    }
    let res = match client::send(r, signal).await {
        Ok(res) => res,
        Err(_) if signal.aborted() => bail!("Cancelled"),
        Err(_) => bail!("{app_name} isn't answering. Start it, then try again."),
    };
    let status = res.status().as_u16();
    if !res.status().is_success() {
        let said: Value = signal.race(res.json()).await?.unwrap_or(Value::Null);
        let e = text(said.get("error"), 500);
        bail!("{}", if e.is_empty() { format!("{app_name} said {status}.") } else { e });
    }
    let ndjson = res.headers().get("content-type").and_then(|v| v.to_str().ok()).unwrap_or("").contains("ndjson");
    if !ndjson {
        let said: Value = signal.race(res.json()).await?.unwrap_or(Value::Null);
        return Ok(clean_result(&said));
    }
    let mut lines = crate::ai::lines(res);
    while let Some(line) = signal.race(lines.next()).await? {
        let Ok(ev) = serde_json::from_str::<Value>(&line?) else { continue };
        match ev.get("type").and_then(Value::as_str) {
            Some("status") => (ctx.status)(&text(ev.get("text"), 200)),
            Some("error") => {
                let e = text(ev.get("error"), 500);
                bail!("{}", if e.is_empty() { "It didn't work." } else { &e });
            }
            Some("result") => return Ok(clean_result(&ev)),
            _ => {}
        }
    }
    bail!("{app_name} stopped before finishing.")
}
