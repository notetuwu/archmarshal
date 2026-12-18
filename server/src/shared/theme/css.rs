// A theme as CSS variables, for the portal and for the apps' pages it embeds.
use super::types::Density;
use super::types::Theme;
use crate::base::js;
use crate::shared::protocol::{Scheme, THEME_VARS};

fn mix(a: &str, b: &str, pct: u32) -> String {
    format!("color-mix(in srgb, {a}, {b} {pct}%)")
}

/// The portal's own CSS variables (the names are the trip planner's, plus a few), in order. With `portal`, and a
/// picture set for the scheme in use, the four surfaces (--bg, --sidebar, --panel, --field) are mixed with
/// transparency by the wallpaper's strength, so the picture (a fixed layer behind everything, in the page) shows
/// through; the same colours stay whole as `--bg-solid` &c, for what must be opaque. An app's page gets the same
/// (app_theme_css below): its frame is see-through, so it looks part of the portal.
pub fn theme_vars(t: &Theme, portal: bool) -> Vec<(&'static str, String)> {
    let (c, dark, wp) = (&t.colors, t.scheme == Scheme::Dark, &t.wallpaper);
    let wall = if !portal {
        ""
    } else if dark {
        wp.dark.as_str()
    } else {
        wp.light.as_str()
    };
    // The picture shows by the strength: 0 leaves the surface whole, 100 opens it most of the way.
    let see = |base: &str, k: f64| {
        if wall.is_empty() {
            base.to_string()
        } else {
            let pct = (100.0 - wp.strength * k).round().max(10.0);
            format!("color-mix(in srgb, {base} {}%, transparent)", js::num(pct))
        }
    };
    let by = |compact: &str, roomy: &str, cozy: &str| match t.density {
        Density::Compact => compact.to_string(),
        Density::Roomy => roomy.to_string(),
        Density::Cozy => cozy.to_string(),
    };
    vec![
        ("--bg", see(&c.bg, 0.85)),
        ("--sidebar", see(&c.sidebar, 0.75)),
        ("--panel", see(&c.panel, 0.5)),
        ("--field", see(&c.field, 0.5)),
        ("--bg-solid", c.bg.clone()),
        ("--sidebar-solid", c.sidebar.clone()),
        ("--panel-solid", c.panel.clone()),
        ("--field-solid", c.field.clone()),
        ("--ink", c.ink.clone()),
        ("--muted", c.muted.clone()),
        ("--line", c.line.clone()),
        ("--line-strong", mix(&c.line, &c.ink, 16)),
        ("--hover", mix(&c.panel, &c.ink, 7)),
        ("--accent", c.accent.clone()),
        ("--accent-ink", c.accent_ink.clone()),
        ("--accent-soft", mix(&c.panel, &c.accent, 20)),
        ("--ok", c.ok.clone()),
        ("--ok-soft", mix(&c.panel, &c.ok, 18)),
        ("--warn", c.warn.clone()),
        // With a picture behind the portal a window's surface is see-through, so what lies behind it is blurred (at
        // least 12px, more if the picture's own blur is set higher): the page's text then can't be read through it.
        ("--glass", if wall.is_empty() { "none".into() } else { format!("blur({}px)", js::num(wp.blur.max(12.0))) }),
        ("--focus", mix("transparent", &c.accent, 32)),
        ("--shadow", if dark { "none" } else { "0 1px 2px rgba(20,18,15,.04), 0 2px 10px rgba(20,18,15,.04)" }.into()),
        ("--shadow-pop", if dark { "0 10px 32px rgba(0,0,0,.5)" } else { "0 8px 28px rgba(20,18,15,.16)" }.into()),
        ("--radius", format!("{}px", js::num(t.radius))),
        ("--radius-lg", format!("{}px", js::num((t.radius * 1.5).round()))),
        ("--radius-box", format!("{}px", js::num((t.radius * 2.25).round().min(22.0)))),
        ("--font", t.font.css().into()),
        ("--font-size", format!("{}px", js::num(t.font_size))),
        ("--pad", by("0.8", "1.25", "1")),
        ("--control-h", by("32px", "40px", "36px")),
        ("color-scheme", t.scheme.as_str().into()),
    ]
}

/// The same look as a stylesheet for an app's page shown inside the portal: the variables of the protocol
/// (THEME_VARS) set on :root, strongly enough to win over an app's own light and dark themes, and the font. An app
/// that styles itself with these names follows the portal's theme without doing anything else.
pub fn app_theme_css(t: &Theme) -> String {
    // The portal's own surfaces, see-through over a picture as its are, and its glass: an app's frame has no
    // background, so the picture behind the portal shows through the app's page too, and its menus blur it.
    let v = theme_vars(t, true);
    let get = |n: &str| v.iter().find(|(k, _)| *k == n).map_or("", |(_, x)| x.as_str());
    let vars: Vec<String> = THEME_VARS.iter().map(|n| format!("{n}: {};", get(n))).collect();
    let chevron = format!(
        "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='{}' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
        js::encode(&t.colors.muted)
    );
    let (font, size) = (get("--font"), get("--font-size"));
    format!(
        "html:root, html:root[data-theme] {{ {} --chevron: {chevron}; color-scheme: {}; }}\n\
         html {{ background: transparent; }} html body {{ background: var(--bg); }}\n\
         html body {{ font-family: {font}; font-size: {size}; }}\n\
         html button.primary, html .btn {{ font-family: {font}; }}\n",
        vars.join(" "),
        t.scheme.as_str()
    )
}
