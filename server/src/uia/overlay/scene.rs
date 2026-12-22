// What is to be shown on the screen, in one place behind a lock: the server's thread and a walkthrough's write it, and
// the windows' own thread (window.rs) reads it and draws when `version` moved. What the island does and says is
// acts.rs; the conversation's state (listening, muted) comes from the page through it.
pub use super::types::{How, Look, Mark, Talk};
use super::window;
use crate::store::read_settings;
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::time::{Duration, Instant};

#[derive(Clone, Default)]
pub struct Scene {
    pub version: u64,
    /// The chat whose answer is written out; None: nothing is shown.
    pub chat: Option<String>,
    /// The small line at the top ("Step 2 of 4").
    pub head: String,
    pub text: String,
    /// The next words belong to a new answer: the ones there go.
    pub fresh: bool,
    /// The person closed the bubble: it stays away until their next message.
    pub closed: bool,
    /// The person closed the island too: nothing shows until their next message.
    pub hidden: bool,
    /// A turn is being worked on, and what it does now ("Thinking", "Reading a window").
    pub busy: bool,
    pub doing: String,
    /// When the turn ended (the island stays a moment).
    pub done: Option<Instant>,
    pub talk: Option<Talk>,
    pub marks: Vec<Mark>,
    /// When the marks came (the line grows), and when they go by themselves.
    pub marked: Option<Instant>,
    pub until: Option<Instant>,
    /// The mouse goes through the bubble: the model is clicking, maybe under it.
    pub through: bool,
    /// Where the X is on the screen now (window.rs says it).
    pub close_at: Option<(i32, i32)>,
    pub look: Look,
}

static SCENE: LazyLock<Mutex<Scene>> = LazyLock::new(Mutex::default);

pub fn scene() -> MutexGuard<'static, Scene> {
    SCENE.lock().unwrap_or_else(|e| e.into_inner())
}
pub fn change(f: impl FnOnce(&mut Scene)) {
    let mut s = scene();
    f(&mut s);
    s.version += 1;
}
/// Everything of the turn before goes; the conversation and the look stay.
fn fresh(s: &mut Scene, chat: Option<String>) {
    let (talk, look) = (s.talk.take(), std::mem::take(&mut s.look));
    *s = Scene { version: s.version, chat, talk, look, ..Scene::default() };
}

fn color(hex: &str) -> u32 {
    let h = hex.trim_start_matches('#');
    let full: String =
        if h.len() == 3 { h.chars().flat_map(|c| [c, c]).collect() } else { h.chars().take(6).collect() };
    0xff00_0000 | u32::from_str_radix(&full, 16).unwrap_or(0x80_8080)
}

/// This chat works on the desktop: its answer is written out there from now on. On the server's thread (settings).
pub fn join(chat: &str) {
    let t = read_settings().theme.clone();
    change(|s| {
        if s.chat.as_deref() != Some(chat) {
            fresh(s, Some(chat.to_string()));
        }
        let c = &t.colors;
        s.look = Look {
            panel: color(&c.panel),
            ink: color(&c.ink),
            muted: color(&c.muted),
            line: color(&c.line),
            accent: color(&c.accent),
            accent_ink: color(&c.accent_ink),
            ok: color(&c.ok),
            radius: t.radius as f32 * 1.5,
            size: t.font_size as f32,
            brand: t.brand.clone(),
            words: t.layout.words,
        };
    });
    window::start();
    super::acts::listen();
}
/// A turn the person asked for starts: its answer is written out on the screen whenever Archmarshal isn't in front
/// (minimised, or behind another window), and nothing of the turn before stays.
pub fn begin(chat: &str) {
    change(|s| fresh(s, None));
    join(chat);
    change(|s| (s.busy, s.doing) = (true, "Thinking".into()));
}
/// The chat starts a turn of someone else's: nothing of the last one stays on the screen.
pub fn leave(chat: &str) {
    change(|s| {
        if s.chat.as_deref() == Some(chat) {
            fresh(s, None);
        }
    });
}
/// The turn ended (done, stopped or failed).
pub fn finish(chat: &str) {
    change(|s| {
        if s.chat.as_deref() == Some(chat) {
            (s.busy, s.doing, s.done) = (false, String::new(), Some(Instant::now()));
        }
    });
}
/// What the turn does now, for the island ("Thinking", a step's label). Only when it changed.
pub fn status(chat: &str, doing: &str) {
    let mut s = scene();
    if s.chat.as_deref() == Some(chat) && s.busy && s.doing != doing {
        s.doing = doing.to_string();
        s.version += 1;
    }
}
/// The model starts to answer again: its first words take the place of what's there.
pub fn round(chat: &str) {
    let mut s = scene();
    if s.chat.as_deref() == Some(chat) {
        s.fresh = true;
    }
}
pub fn write(chat: &str, words: &str) {
    change(|s| {
        if s.chat.as_deref() != Some(chat) {
            return;
        }
        if std::mem::take(&mut s.fresh) {
            s.text.clear();
            s.head.clear();
        }
        s.text.push_str(words);
        if s.busy {
            s.doing = "Answering".into();
        }
    });
}
/// A step, or something pointed out: its words in the bubble and the marks with a line to each. `stay`: how long the
/// marks stay (None: until they're changed).
pub fn guide(head: &str, text: &str, marks: Vec<Mark>, stay: Option<Duration>) {
    change(|s| {
        // (The same marks a little further on, as a window is moved: the line doesn't grow again.)
        if s.marks.len() != marks.len() || s.text != text || s.head != head {
            s.marked = Some(Instant::now());
        }
        s.head = head.to_string();
        s.text = text.to_string();
        s.fresh = true;
        s.marks = marks;
        s.until = stay.map(|d| Instant::now() + d);
    });
}
pub fn unmark() {
    change(|s| s.marks.clear());
}
/// Archmarshal's name as the person set it, which its window has as its title.
pub fn brand() -> String {
    scene().look.brand.clone()
}
/// Where the bubble's X is on the screen, while it's shown.
pub fn close_at() -> Option<(i32, i32)> {
    scene().close_at
}
pub fn closed() -> bool {
    let s = scene();
    s.closed || s.hidden
}
pub fn close() {
    change(|s| {
        s.closed = true;
        s.marks.clear();
    });
}
/// Lets the mouse through while the model clicks, so it never presses the bubble.
pub fn aside(on: bool) {
    change(|s| s.through = on);
}
