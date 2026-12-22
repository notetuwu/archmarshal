// Making a theme sent from anywhere whole and safe.
use super::layout::clean_layout;
use super::presets::{default_theme, preset};
use super::types::{FontKey, Theme, ThemeColors, WallFit, WallPos, Wallpaper, default_wallpaper};
use crate::base::js;
use crate::shared::protocol::Scheme;
use serde_json::Value;

/// A number between `lo` and `hi`, or the fallback for what isn't one.
fn num(v: Option<&Value>, lo: f64, hi: f64, fallback: f64) -> f64 {
    match v {
        None | Some(Value::Null) => fallback,
        Some(Value::String(s)) if s.is_empty() => fallback,
        Some(v) => {
            let n = js::number(v);
            if n.is_finite() { n.max(lo).min(hi) } else { fallback }
        }
    }
}
fn string(v: Option<&Value>) -> Option<&str> {
    v.and_then(Value::as_str)
}

/// A theme with anything missing or odd replaced by the default's.
pub fn clean_theme(t: &Value) -> Theme {
    let d = default_theme();
    let get = |k: &str| t.get(k);
    let c = get("colors").filter(|c| c.is_object());
    let color = |k: &str, fallback: &String| match c.and_then(|c| c.get(k)).and_then(Value::as_str) {
        Some(s) if re!(r"(?i)^#[0-9a-f]{6}$").is_match(s) => s.to_string(),
        _ => fallback.clone(),
    };
    let dc = &d.colors;
    let colors = ThemeColors {
        bg: color("bg", &dc.bg),
        sidebar: color("sidebar", &dc.sidebar),
        panel: color("panel", &dc.panel),
        field: color("field", &dc.field),
        ink: color("ink", &dc.ink),
        muted: color("muted", &dc.muted),
        line: color("line", &dc.line),
        accent: color("accent", &dc.accent),
        accent_ink: color("accentInk", &dc.accent_ink),
        ok: color("ok", &dc.ok),
        warn: color("warn", &dc.warn),
    };
    let w = get("wallpaper").filter(|w| w.is_object());
    let wg = |k: &str| w.and_then(|w| w.get(k));
    let dw = default_wallpaper();
    let wall_url = |k: &str| match string(wg(k)) {
        Some(s) if re!(r#"^/api/wallpaper/(dark|light)\.(jpe?g|png|webp|gif)(\?[^/\s"']*)?$"#).is_match(s) => s.into(),
        _ => String::new(),
    };
    let wallpaper = Wallpaper {
        dark: wall_url("dark"),
        light: wall_url("light"),
        strength: num(wg("strength"), 0.0, 100.0, dw.strength),
        blur: num(wg("blur"), 0.0, 24.0, dw.blur),
        fit: string(wg("fit")).and_then(WallFit::parse).unwrap_or(dw.fit),
        pos: string(wg("pos")).and_then(WallPos::parse).unwrap_or(dw.pos),
    };
    let preset_id = match string(get("preset")) {
        Some(p) if p.is_empty() || preset(p).is_some() => p.to_string(),
        _ if get("colors").is_some_and(js::truthy) => String::new(),
        _ => d.preset.clone(),
    };
    Theme {
        preset: preset_id,
        scheme: string(get("scheme")).and_then(Scheme::parse).unwrap_or(d.scheme),
        colors,
        font: string(get("font")).and_then(FontKey::parse).unwrap_or(d.font),
        font_size: num(get("fontSize"), 12.0, 18.0, d.font_size),
        radius: num(get("radius"), 0.0, 20.0, d.radius),
        density: string(get("density")).and_then(super::types::Density::parse).unwrap_or(d.density),
        brand: match string(get("brand")).map(js::trim) {
            Some(b) if !b.is_empty() => js::cut(b, 30).to_string(),
            _ => d.brand.clone(),
        },
        tagline: string(get("tagline")).map_or(d.tagline.clone(), |s| js::cut(s, 80).to_string()),
        wallpaper,
        layout: clean_layout(get("layout")),
    }
}
