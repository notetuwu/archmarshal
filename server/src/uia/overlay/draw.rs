// How the speech bubble looks: white and rounded, with the words in bold, like a person's note on the
// screen, and an X at its end. Answers that run long are cut at a height and scrolled with the wheel. What's drawn on
// the screen beside it is ink.rs.
use super::canvas::Canvas;
use super::place::Box4;
use super::scene::Look;

/// The room around the bubble for its shadow, before scaling.
pub const SHADOW: f32 = 14.0;
const WIDEST: f32 = 400.0;
/// The words' height at most; longer answers are scrolled with the wheel.
const MOST: f32 = 300.0;
const PAPER: u32 = 0xffff_ffff;
const INK: u32 = 0xff16_161a;
const SOFT: u32 = 0xff8a_8a90;

pub struct Bubble {
    pub canvas: Canvas,
    /// The bubble itself, without the shadow's room.
    pub size: (i32, i32),
    /// As it's drawn now, on its way to `size` (it grows smoothly).
    pub now: (i32, i32),
    /// Where the X is, in the picture.
    pub x: Box4,
    /// How far the words can be scrolled.
    pub room: f32,
}

/// `up`: how far it's scrolled (None: to the end, where the words are being written). `now`: its size as it was drawn
/// last; it's drawn a step nearer to the size its words want.
/// `most`: how high it may get, in pixels (the screen's room).
pub fn bubble(
    look: &Look,
    head: &str,
    text: &str,
    up: Option<f32>,
    now: Option<(i32, i32)>,
    most: f32,
    s: f32,
) -> Option<Bubble> {
    let size = ((look.size * 1.15).clamp(13.0, 20.0) * s).round();
    let (pad_x, pad_y, shadow, cross) = (20.0 * s, 12.0 * s, (SHADOW * s).round(), 24.0 * s);
    let probe = Canvas::new(1, 1)?;
    let (tw, full) = probe.measure(text, size, WIDEST * s, true);
    let shown = full.min(MOST * s).min((most - pad_y * 2.0 - 40.0 * s).max(size * 2.0));
    let small = (size * 0.72).round();
    let top = if head.is_empty() { 0.0 } else { probe.measure(head, small, WIDEST * s, true).1 + 2.0 * s };
    let want = ((tw.max(80.0 * s) + pad_x * 2.0 + cross).round(), (pad_y * 2.0 + top + shown).round());
    let near = |was: i32, to: f32| {
        if (to - was as f32).abs() < 2.0 { to } else { (was as f32 + (to - was as f32) * 0.35).round() }
    };
    let (w, h) = now.map_or(want, |n| (near(n.0, want.0), near(n.1, want.1)));
    let c = Canvas::new((want.0.max(w) + shadow * 2.0) as i32, (want.1.max(h) + shadow * 2.0) as i32)?;
    let r = (h / 2.0).min(24.0 * s);
    let (x0, y0) = (shadow, shadow);
    for i in 1..shadow as i32 {
        let g = i as f32;
        c.fill((x0 - g, y0 - g * 0.5, w + g * 2.0, h + g * 1.7), r + g, 0x0600_0000);
    }
    c.fill((x0, y0, w, h), r, PAPER);
    let left = x0 + pad_x;
    if !head.is_empty() {
        c.text(head, (left, y0 + pad_y, w, top), 0.0, small, true, look.accent);
    }
    let room = (full - shown).max(0.0);
    let up = up.unwrap_or(room).clamp(0.0, room);
    let words =
        (left, y0 + pad_y + top, (tw + 2.0).min(w - pad_x * 2.0 - cross + 2.0), shown.min(h - pad_y * 2.0 - top));
    c.text(text, words, up, size, true, INK);
    if room > 0.0 {
        let long = (shown * shown / full).max(20.0 * s);
        let y = words.1 + (shown - long) * up / room;
        c.fill((x0 + w - 9.0 * s, y, 3.0 * s, long), 1.5 * s, 0x6600_0000);
    }
    let (cx, cy, arm) = (x0 + w - pad_x * 0.55 - 6.0 * s, y0 + pad_y + top + size * 0.62, 4.0 * s);
    c.line(&[(cx - arm, cy - arm), (cx + arm, cy + arm)], SOFT, 1.7 * s);
    c.line(&[(cx - arm, cy + arm), (cx + arm, cy - arm)], SOFT, 1.7 * s);
    let hit = 15.0 * s;
    let x = ((cx - hit) as i32, (cy - hit) as i32, (hit * 2.0) as i32, (hit * 2.0) as i32);
    Some(Bubble { canvas: c, size: (want.0 as i32, want.1 as i32), now: (w as i32, h as i32), x, room })
}
