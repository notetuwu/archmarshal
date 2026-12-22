// The shape of a theme (colours, fonts, the picture behind) and the words for its parts.
use super::layout::Layout;
use crate::shared::protocol::Scheme;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeColors {
    pub bg: String,
    pub sidebar: String,
    pub panel: String,
    pub field: String,
    pub ink: String,
    pub muted: String,
    pub line: String,
    pub accent: String,
    pub accent_ink: String,
    pub ok: String,
    pub warn: String,
}
impl ThemeColors {
    /// The colours' names in the order they're kept, each with its value.
    pub fn each(&self) -> [(&'static str, &String); 11] {
        [
            ("bg", &self.bg),
            ("sidebar", &self.sidebar),
            ("panel", &self.panel),
            ("field", &self.field),
            ("ink", &self.ink),
            ("muted", &self.muted),
            ("line", &self.line),
            ("accent", &self.accent),
            ("accentInk", &self.accent_ink),
            ("ok", &self.ok),
            ("warn", &self.warn),
        ]
    }
}

str_enum! {
    pub enum WallFit { Cover = "cover", Contain = "contain", Tile = "tile" }
}
str_enum! {
    pub enum WallPos {
        Center = "center", Top = "top", Bottom = "bottom", Left = "left", Right = "right", TopLeft = "top left",
        TopRight = "top right", BottomLeft = "bottom left", BottomRight = "bottom right",
    }
}
impl WallPos {
    /// As CSS's background-position says it.
    pub fn css(self) -> &'static str {
        match self {
            WallPos::Center => "center",
            WallPos::Top => "center top",
            WallPos::Bottom => "center bottom",
            WallPos::Left => "left center",
            WallPos::Right => "right center",
            WallPos::TopLeft => "left top",
            WallPos::TopRight => "right top",
            WallPos::BottomLeft => "left bottom",
            WallPos::BottomRight => "right bottom",
        }
    }
}
/// A picture behind the portal's own surfaces (Settings → Theme). The pictures are kept on the server (data/) and
/// served from /api/wallpaper/…; a scheme shows the picture of its own when one is set. Only the portal has the
/// picture: an app's page inside it stays opaque, with its own look.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Wallpaper {
    /// The address of the picture for each kind ("" when none is set).
    pub dark: String,
    pub light: String,
    /// How much of it shows: the surfaces are mixed with transparency by this (0: nothing shows, 100: most of it).
    #[serde(serialize_with = "crate::shared::num::f")]
    pub strength: f64,
    /// Blur in pixels (0–24), so text stays readable over a busy picture.
    #[serde(serialize_with = "crate::shared::num::f")]
    pub blur: f64,
    pub fit: WallFit,
    pub pos: WallPos,
}
pub fn default_wallpaper() -> Wallpaper {
    Wallpaper {
        dark: String::new(),
        light: String::new(),
        strength: 55.0,
        blur: 0.0,
        fit: WallFit::Cover,
        pos: WallPos::Center,
    }
}

str_enum! {
    pub enum Density { Compact = "compact", Cozy = "cozy", Roomy = "roomy" }
}
str_enum! {
    pub enum FontKey { Inter = "inter", System = "system", Mono = "mono", Serif = "serif", Rounded = "rounded" }
}
impl FontKey {
    pub fn name(self) -> &'static str {
        match self {
            FontKey::Inter => "Inter",
            FontKey::System => "System",
            FontKey::Mono => "Monospace",
            FontKey::Serif => "Serif",
            FontKey::Rounded => "Rounded",
        }
    }
    pub fn css(self) -> &'static str {
        match self {
            FontKey::Inter => r#"Inter, "Segoe UI", system-ui, sans-serif"#,
            FontKey::System => r#"system-ui, "Segoe UI", sans-serif"#,
            FontKey::Mono => r#""JetBrains Mono", "Cascadia Code", Consolas, ui-monospace, monospace"#,
            FontKey::Serif => r#"Georgia, "Iowan Old Style", "Times New Roman", serif"#,
            FontKey::Rounded => r#""Nunito", "Segoe UI Variable Display", "Trebuchet MS", system-ui, sans-serif"#,
        }
    }
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Theme {
    /// The preset it started from ("" once changed by hand).
    pub preset: String,
    pub scheme: Scheme,
    pub colors: ThemeColors,
    pub font: FontKey,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub font_size: f64,
    #[serde(serialize_with = "crate::shared::num::f")]
    pub radius: f64,
    pub density: Density,
    /// The name in the sidebar and on the start page, and the line under it.
    pub brand: String,
    pub tagline: String,
    /// The picture behind the portal (Settings → Theme).
    pub wallpaper: Wallpaper,
    /// How the window is laid out and how things move in it (Settings → Theme → Layout).
    pub layout: Layout,
}

/// The words Settings has for each colour.
pub const COLOR_LABELS: &[(&str, &str)] = &[
    ("bg", "Background"),
    ("sidebar", "Sidebar"),
    ("panel", "Panels"),
    ("field", "Fields"),
    ("ink", "Text"),
    ("muted", "Quiet text"),
    ("line", "Lines"),
    ("accent", "Accent"),
    ("accentInk", "Text on accent"),
    ("ok", "Good"),
    ("warn", "Warning"),
];
