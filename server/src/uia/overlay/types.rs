// What the overlay's parts share: how something is pointed out (How, Mark), the theme as it draws it (Look), and the
// conversation as the page tells it (Talk).
use crate::shared::theme::WordsCome;

/// How something is pointed out.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum How {
    /// A line from the bubble to it, and an outline round it.
    #[default]
    Point,
    /// The line alone.
    Arrow,
    Underline,
    Cross,
    /// Strokes of the model's own (`path`).
    Free,
}
/// Something on the screen pointed out: its place in pixels, left, top, width, height.
#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub at: (i32, i32, i32, i32),
    pub how: How,
    pub path: Vec<Vec<(f32, f32)>>,
}

/// The theme's colours (0xAARRGGBB), corners and name, as they were when the chat last used the desktop.
#[derive(Clone, Default)]
pub struct Look {
    pub panel: u32,
    pub ink: u32,
    pub muted: u32,
    pub line: u32,
    pub accent: u32,
    pub accent_ink: u32,
    pub ok: u32,
    pub radius: f32,
    pub size: f32,
    pub brand: String,
    /// How the bubble's words come in (Settings → Theme → Motion).
    pub words: WordsCome,
}

/// The conversation (Talk) as the page tells it: what it's doing, in its own words, and whether it's muted.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Talk {
    pub chat: String,
    pub kind: String,
    pub words: String,
    pub muted: bool,
    pub always: bool,
    pub replying: bool,
}
