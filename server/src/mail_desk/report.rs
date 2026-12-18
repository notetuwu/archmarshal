// What a page says it shows, read field by field (anything else it sends is left out), and its answers to commands.
use super::{answered, set_state};
use crate::base::*;
use crate::shared::mail_desk::*;
use crate::shared::protocol::ViewItem;

/// `String(v || "").slice(0, max)`
fn s(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(v) if js::truthy(v) => js::cut(&js::text(v), max).to_string(),
        _ => String::new(),
    }
}
/// `String(v ?? "").slice(0, max)`
fn s0(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::Null) | None => String::new(),
        Some(v) => js::cut(&js::text(v), max).to_string(),
    }
}
fn compose_of(c: &Value) -> Option<DeskCompose> {
    let x = c.as_object()?;
    let kind = match x.get("kind").map(js::text).as_deref() {
        Some("reply") => ComposeKind::Reply,
        Some("forward") => ComposeKind::Forward,
        Some("draft") => ComposeKind::Draft,
        _ => ComposeKind::New,
    };
    Some(DeskCompose {
        kind,
        account: s0(x.get("account"), 200),
        to: s0(x.get("to"), 2000),
        cc: s0(x.get("cc"), 2000),
        bcc: s0(x.get("bcc"), 2000),
        subject: s0(x.get("subject"), 900),
        body: s0(x.get("body"), 100_000),
        files: x
            .get("files")
            .and_then(Value::as_array)
            .map(|f| f.iter().take(40).map(|f| s0(Some(f), 200)).collect())
            .unwrap_or_default(),
    })
}

/// A page says what it shows (its view), or answers a command.
pub fn desk_report(b: &Value) {
    let mut state = super::desk_state();
    if let Some(st) = b.get("state").filter(|v| v.is_object()) {
        let text_or = |k: &str, max: usize, was: &str| match st.get(k) {
            Some(Value::String(v)) => js::cut(v, max).to_string(),
            _ => was.to_string(),
        };
        state.query = text_or("query", 300, &state.query);
        state.place = text_or("place", 80, &state.place);
        if let Some(items) = st.get("items").and_then(Value::as_array) {
            state.items = items
                .iter()
                .take(60)
                .map(|x| DeskItem {
                    account: s(x.get("account"), usize::MAX),
                    id: s(x.get("id"), usize::MAX),
                    from: s(x.get("from"), 200),
                    subject: s(x.get("subject"), 300),
                    date: s(x.get("date"), usize::MAX),
                    unread: x.get("unread").is_some_and(js::truthy).then_some(true),
                })
                .collect();
        }
        match st.get("open") {
            None => {}
            Some(o) if o.is_object() => {
                state.open = Some(DeskOpen {
                    account: s(o.get("account"), usize::MAX),
                    id: s(o.get("id"), usize::MAX),
                    subject: s(o.get("subject"), 300),
                })
            }
            Some(_) => state.open = None,
        }
        if let Some(c) = st.get("compose") {
            state.compose = compose_of(c);
        }
        if let Some(v) = st.get("view").filter(|v| v.is_object()) {
            let title = s(v.get("title"), 120);
            state.view = PortalView {
                title: if v.get("title").is_some_and(js::truthy) { title } else { "Mail".into() },
                text: s(v.get("text"), 600),
                items: v.get("items").and_then(Value::as_array).map(|items| {
                    items
                        .iter()
                        .take(20)
                        .map(|x| ViewItem { id: s(x.get("id"), usize::MAX), label: s(x.get("label"), 200) })
                        .collect()
                }),
            };
        }
        state.at = js::now();
        set_state(state.clone());
    }
    let Some(ack) = b.get("ack").filter(|a| a.is_object()) else { return };
    let Some(id) = ack.get("id").filter(|v| v.is_number()).map(js::number) else { return };
    if let Some(c) = ack.get("compose") {
        let mut now = super::desk_state();
        now.compose = compose_of(c);
        now.at = js::now();
        set_state(now);
    }
    let got = serde_json::from_value::<DeskAck>(ack.clone()).unwrap_or_else(|_| DeskAck {
        id: id as i64,
        ok: ack.get("ok").is_some_and(js::truthy),
        error: ack.get("error").and_then(Value::as_str).map(String::from),
        ..DeskAck::default()
    });
    answered(DeskAck { id: id as i64, ..got });
}
