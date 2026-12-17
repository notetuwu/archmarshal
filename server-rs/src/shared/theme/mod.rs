// The look of the portal, and how it's handed to the apps it embeds.
// types.rs: a theme's shape; presets.rs: the ready-made ones; clean.rs: making one whole; css.rs: one as CSS.
mod clean;
mod css;
mod presets;
mod types;
pub use clean::clean_theme;
pub use css::{app_theme_css, theme_vars};
pub use presets::{PRESETS, Preset, default_theme, preset};
pub use types::*;
