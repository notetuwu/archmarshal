// The settings tools' shared helpers, and what the browser keeps of the settings, as its page last said.
use crate::base::*;
use crate::shared::own_settings::browser_ids;
use indexmap::IndexMap;
use std::cell::RefCell;

pub use crate::own::tools::str;

/// What a model sent as text: control characters (not tabs or new lines) made a space, trimmed, at most `max` long.
pub fn text(v: Option<&Value>, max: usize) -> String {
    match v {
        Some(Value::String(s)) => {
            let s = re!(r"[\x00-\x08\x0b-\x1f]+").replace_all(s, " ");
            js::cut(js::trim(&s), max).to_string()
        }
        Some(v @ (Value::Number(_) | Value::Bool(_))) => js::text(v),
        _ => String::new(),
    }
}

thread_local! {
    static BROWSER: RefCell<IndexMap<String, Map<String, Value>>> = RefCell::default();
    static LAST: RefCell<Option<Map<String, Value>>> = const { RefCell::new(None) };
}

/// What a page sent with a turn (only the table's browser settings, plain values).
pub fn note_browser(chat_id: &str, values: &Value) {
    let Some(values) = values.as_object() else { return };
    let mut clean = Map::new();
    for id in browser_ids() {
        let ok = match values.get(*id) {
            Some(Value::Bool(_)) => true,
            Some(Value::Number(n)) => n.as_f64().is_some_and(f64::is_finite),
            Some(Value::String(s)) => js::len(s) <= 600,
            _ => false,
        };
        if ok {
            clean.insert(id.to_string(), values[*id].clone());
        }
    }
    if clean.is_empty() {
        return;
    }
    LAST.set(Some(clean.clone()));
    set(chat_id, clean);
}
/// Keeps a chat's (a Map's order: one already there keeps its place).
pub fn set(chat_id: &str, values: Map<String, Value>) {
    BROWSER.with_borrow_mut(|b| {
        b.insert(chat_id.to_string(), values);
        if b.len() > 200 {
            b.shift_remove_index(0);
        }
    });
}
pub fn browser_of(chat_id: &str) -> Option<Map<String, Value>> {
    BROWSER.with_borrow(|b| b.get(chat_id).cloned()).or_else(|| LAST.with_borrow(Clone::clone))
}
