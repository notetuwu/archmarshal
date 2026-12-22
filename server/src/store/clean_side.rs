// Settings.side as read from settings.json, made safe (clean.rs).
use crate::shared::types::*;
use serde_json::Value;

/// `kept`: the settings were there before (a copy from before the first start asked anything isn't asked now).
pub fn clean_side(s: Option<&Value>, kept: bool) -> SideSettings {
    let get = |k: &str| s.and_then(|s| s.get(k));
    let mut hide: Vec<SidePart> = vec![];
    for p in get("hide").and_then(Value::as_array).into_iter().flatten() {
        if let Some(p) = p.as_str().and_then(SidePart::parse).filter(|p| !hide.contains(p)) {
            hide.push(p);
        }
    }
    let icons = get("icons").and_then(Value::as_object).into_iter().flatten().filter_map(|(id, icon)| {
        let icon = icon.as_str()?;
        let ok = re!(r"^[\w-]{1,60}$").is_match(id) && icon_ok(icon);
        ok.then(|| (id.clone(), icon.to_string()))
    });
    SideSettings {
        ai: get("ai") != Some(&Value::Bool(false)),
        hide,
        asked: get("asked").and_then(Value::as_bool).unwrap_or(kept),
        icons: icons.take(60).collect(),
    }
}
/// An icon's name, or a picture kept in data/app-icons.
fn icon_ok(icon: &str) -> bool {
    re!(r"^([a-z][a-z0-9-]{0,40}|pic:[0-9a-f]{16}\.png)$").is_match(icon)
}
