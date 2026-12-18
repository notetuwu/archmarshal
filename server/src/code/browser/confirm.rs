// Whether something is on the open page as a model says it is (code/shown): the element found and seen, its words and
// styles compared, and whether what the page loaded has the change in it. With a picture when it's so.
use super::open::evaluate;
use super::protocol::settle;
use super::session::with;
use super::shot::shoot;
use crate::base::{Res, js};
use serde_json::{Value, json};

const CONFIRM: &str = include_str!("confirm.txt");

/// `ask`: { selector, text, style, gone, beside, names }. The answer: { ok, why | seen, url, loaded, named, errors,
/// shot } (named: how many of the names what the page loaded has; loaded: whether that could be read).
pub async fn confirm(chat_id: &str, ask: &Value) -> Res<Value> {
    let (id, ask) = (chat_id.to_string(), js::json(ask));
    with(chat_id, false, |b| async move {
        settle(&b, 3000).await;
        let mut got = evaluate(&b, &format!("{CONFIRM}({ask})"), 20_000).await?;
        got["url"] = json!(b.url());
        let mut errors = b.s.borrow().errors.clone();
        errors.extend(b.s.borrow().failed.iter().map(|f| format!("Request failed: {f}")));
        got["errors"] = json!(errors);
        if got["ok"] == Value::Bool(true) {
            if let Ok(shot) = shoot(&b, false).await {
                let named = if shot.title.is_empty() { &shot.url } else { &shot.title };
                let kept = crate::loops::loop_shot(&id, &shot.png, &format!("{named} (confirmed)"));
                if !kept.is_empty() {
                    got["shot"] = json!(kept);
                }
            }
        }
        Ok(got)
    })
    .await
}
