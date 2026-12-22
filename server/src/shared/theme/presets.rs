// The ready-made themes, and the default one. The first two are the trip planner's own dark and light colours. A
// preset carries no wallpaper of its own: the picture behind the portal is the person's, and stays when the preset
// changes.
use super::layout::Layout;
use super::types::{Density, FontKey, Theme, ThemeColors, default_wallpaper};
use crate::shared::protocol::Scheme;

pub struct Preset {
    pub id: &'static str,
    pub name: &'static str,
    pub scheme: Scheme,
    /// bg, sidebar, panel, field, ink, muted, line, accent, accentInk, ok, warn
    pub colors: [&'static str; 11],
    pub font: FontKey,
    pub font_size: f64,
    pub radius: f64,
    pub density: Density,
}
const BRAND: &str = "Archmarshal";
const TAGLINE: &str = "Your apps, under one command.";
const fn base(id: &'static str, name: &'static str, scheme: Scheme, colors: [&'static str; 11]) -> Preset {
    Preset { id, name, scheme, colors, font: FontKey::Inter, font_size: 14.0, radius: 8.0, density: Density::Cozy }
}
use Scheme::{Dark, Light};
pub const PRESETS: &[Preset] = &[
    base(
        "planner-dark",
        "Planner dark",
        Dark,
        [
            "#121212", "#0c0c0d", "#1b1b1c", "#232325", "#ececea", "#a09d98", "#2e2e30", "#ff5c74", "#1b0a0d",
            "#6cc890", "#e6a640",
        ],
    ),
    base(
        "planner-light",
        "Planner light",
        Light,
        [
            "#f4f4f2", "#ebeae6", "#ffffff", "#fafaf9", "#1c1b1a", "#6b6864", "#e3e1dd", "#c8102e", "#ffffff",
            "#217a49", "#b26a00",
        ],
    ),
    Preset {
        font: FontKey::Mono,
        font_size: 13.0,
        radius: 10.0,
        ..base(
            "voyage",
            "Voyage",
            Dark,
            [
                "#262b36", "#0d0d0f", "#1c2029", "#11141a", "#d7e3f4", "#7d8ba1", "#353c4a", "#f07c8a", "#1d0b0e",
                "#63d08a", "#e8b45a",
            ],
        )
    },
    Preset {
        radius: 6.0,
        ..base(
            "fjord",
            "Fjord",
            Dark,
            [
                "#2e3440", "#272c36", "#3b4252", "#343b49", "#eceff4", "#a3adbf", "#4c566a", "#88c0d0", "#1f2a30",
                "#a3be8c", "#ebcb8b",
            ],
        )
    },
    Preset {
        font: FontKey::Mono,
        font_size: 13.0,
        radius: 2.0,
        density: Density::Compact,
        ..base(
            "terminal",
            "Terminal",
            Dark,
            [
                "#050805", "#020402", "#0b120b", "#0f190f", "#b8f5b0", "#5f9a5a", "#1c331b", "#39ff6a", "#021005",
                "#39ff6a", "#ffd75e",
            ],
        )
    },
    Preset {
        font: FontKey::Serif,
        font_size: 15.0,
        radius: 4.0,
        density: Density::Roomy,
        ..base(
            "paper",
            "Paper",
            Light,
            [
                "#f6f1e7", "#ece5d6", "#fffdf8", "#fbf7ee", "#2b2620", "#7a7064", "#ddd3c0", "#8a4b2a", "#fff8ee",
                "#4f7a3a", "#a86a12",
            ],
        )
    },
    Preset {
        font: FontKey::Rounded,
        radius: 14.0,
        ..base(
            "dusk",
            "Dusk",
            Dark,
            [
                "#1a1625", "#130f1c", "#231d33", "#2b2440", "#ece6ff", "#a99fc4", "#3a3154", "#b794ff", "#170f2b",
                "#7fd6a8", "#f0b86a",
            ],
        )
    },
];

pub fn preset(id: &str) -> Option<&'static Preset> {
    PRESETS.iter().find(|p| p.id == id)
}
impl Preset {
    pub fn colors(&self) -> ThemeColors {
        let c = self.colors.map(String::from);
        let [bg, sidebar, panel, field, ink, muted, line, accent, accent_ink, ok, warn] = c;
        ThemeColors { bg, sidebar, panel, field, ink, muted, line, accent, accent_ink, ok, warn }
    }
    /// The preset as a whole theme, with the brand, the tagline and no wallpaper.
    pub fn theme(&self) -> Theme {
        Theme {
            preset: self.id.into(),
            scheme: self.scheme,
            colors: self.colors(),
            font: self.font,
            font_size: self.font_size,
            radius: self.radius,
            density: self.density,
            brand: BRAND.into(),
            tagline: TAGLINE.into(),
            wallpaper: default_wallpaper(),
            layout: Layout::default(),
        }
    }
}
/// The theme a fresh copy starts with: Planner dark.
pub fn default_theme() -> Theme {
    PRESETS[0].theme()
}
