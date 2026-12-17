// What can be measured of how a page looks, for a model that can't see pictures.
use super::open::evaluate;
use super::protocol::settle;
use super::session::with;
use super::state::Browser;
use crate::base::{Res, js};

/// What can be told about how the page looks without looking at it: its outline, its pictures, the colours of its
/// main parts, and what's measurably wrong (parts wider than the window, text that's cut off or lies on other text,
/// text too faint to read). For a model that can't see pictures, and as checks that aren't opinions. (The
/// TypeScript's own script, word for word.)
const LOOK: &str = include_str!("look.txt");

pub async fn look_at(b: &Browser) -> Res<String> {
    let t = evaluate(b, LOOK, 8000).await?;
    let s = if js::truthy(&t) { js::text(&t) } else { String::new() };
    Ok(if js::len(&s) > 2600 { format!("{}…", js::cut(&s, 2600)) } else { s })
}
/// That description, of the page as it is now.
pub async fn look(chat_id: &str) -> Res<String> {
    with(chat_id, false, |b| async move {
        settle(&b, 2000).await;
        look_at(&b).await
    })
    .await
}
