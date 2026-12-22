// How the speech bubble looks: a dark rounded card like the island's capsule (surface.rs), the words in plain light
// text, a walkthrough's step as small bars over them, and a quiet X at its corner. Answers that run long are cut at a
// height and scrolled with the wheel. What's drawn on the screen beside it is ink.rs.
use super::canvas::Canvas;
use super::place::Box4;
use super::scene::Look;
use super::surface::{BRIGHT, FAINT, SHADOW, SOFT, surface};
use super::typing::Fresh;
use crate::shared::theme::WordsCome;

const WIDEST: f32 = 380.0;
/// The words' height at most; longer answers are scrolled with the wheel.
const MOST: f32 = 300.0;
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

/// `fresh`: the words still coming in, drawn as far as they are.
/// `up`: how far it's scrolled (None: to the end, where the words are being written). `now`: its size as it was drawn
/// last; it's drawn a step nearer to the size its words want.
/// `most`: how high it may get, in pixels (the screen's room).
pub fn bubble(
    look: &Look,
    head: &str,
    (text, fresh): (&str, &[Fresh]),
    up: Option<f32>,
    now: Option<(i32, i32)>,
    most: f32,
    s: f32,
) -> Option<Bubble> {
    let size = ((look.size * 1.08).clamp(13.0, 20.0) * s).round();
    let (pad_x, pad_y, shadow, cross) = (18.0 * s, 14.0 * s, (SHADOW * s).round(), 26.0 * s);
    let probe = Canvas::new(1, 1)?;
    let (tw, full) = probe.measure(text, size, WIDEST * s, false);
    let shown = full.min(MOST * s).min((most - pad_y * 2.0 - 40.0 * s).max(size * 2.0));
    let small = (size * 0.8).round();
    let head_at = if head.is_empty() { (0.0, 0.0) } else { probe.measure(head, small, WIDEST * s, false) };
    let top = if head.is_empty() { 0.0 } else { head_at.1 + 6.0 * s };
    let want = (
        (tw.max(if head.is_empty() { 60.0 } else { 170.0 } * s) + pad_x * 2.0 + cross).round(),
        (pad_y * 2.0 + top + shown).round(),
    );
    let near = |was: i32, to: f32| {
        if (to - was as f32).abs() < 2.0 { to } else { (was as f32 + (to - was as f32) * 0.35).round() }
    };
    let (w, h) = now.map_or(want, |n| (near(n.0, want.0), near(n.1, want.1)));
    let c = Canvas::new((want.0.max(w) + shadow * 2.0) as i32, (want.1.max(h) + shadow * 2.0) as i32)?;
    let r = (h / 2.0).min(18.0 * s);
    let (x0, y0) = (shadow, shadow);
    surface(&c, (x0, y0, w, h), r, s);
    let left = x0 + pad_x;
    if !head.is_empty() {
        c.text(head, (left, y0 + pad_y, w, head_at.1), 0.0, small, false, SOFT);
        steps(&c, look, head, (left + head_at.0 + 6.0 * s, y0 + pad_y + head_at.1 / 2.0), s);
    }
    let room = (full - shown).max(0.0);
    let up = up.unwrap_or(room).clamp(0.0, room);
    let words =
        (left, y0 + pad_y + top, (tw + 2.0).min(w - pad_x * 2.0 - cross + 2.0), shown.min(h - pad_y * 2.0 - top));
    let coming = c.places(text, fresh, words.2, size, false);
    c.text_but(text, words, up, size, false, BRIGHT, &coming);
    for (f, at) in fresh.iter().zip(&coming) {
        // (Slowing down at the end, as the chat's words do.)
        let part = 1.0 - (1.0 - f.part).powi(2);
        let low = if look.words == WordsCome::Rise { (1.0 - part) * size * 0.45 } else { 0.0 };
        let ink = (part * 255.0) as u32 * 0x0100_0000 | BRIGHT & 0x00ff_ffff;
        c.word(text, words, up, size, false, ink, *at, low);
    }
    if room > 0.0 {
        let long = (shown * shown / full).max(20.0 * s);
        let y = words.1 + (shown - long) * up / room;
        c.fill((x0 + w - 9.0 * s, y, 3.0 * s, long), 1.5 * s, 0x55ff_ffff);
    }
    // (Level with the first line.)
    let first = if head.is_empty() { size * 0.68 } else { head_at.1 / 2.0 };
    let (cx, cy, arm) = (x0 + w - 20.0 * s, y0 + pad_y + first, 3.4 * s);
    c.fill((cx - 9.0 * s, cy - 9.0 * s, 18.0 * s, 18.0 * s), 9.0 * s, FAINT);
    c.line(&[(cx - arm, cy - arm), (cx + arm, cy + arm)], SOFT, 1.4 * s);
    c.line(&[(cx - arm, cy + arm), (cx + arm, cy - arm)], SOFT, 1.4 * s);
    let hit = 15.0 * s;
    let x = ((cx - hit) as i32, (cy - hit) as i32, (hit * 2.0) as i32, (hit * 2.0) as i32);
    Some(Bubble { canvas: c, size: (want.0 as i32, want.1 as i32), now: (w as i32, h as i32), x, room })
}

/// "Step 2 of 4" as four small bars after it, the first two in the accent.
fn steps(c: &Canvas, look: &Look, head: &str, (x, y): (f32, f32), s: f32) {
    let mut numbers = head.split_whitespace().filter_map(|w| w.parse::<usize>().ok());
    let (Some(at), Some(of @ 2..=8)) = (numbers.next(), numbers.next()) else { return };
    for i in 0..of {
        let color = if i < at { look.accent } else { FAINT };
        c.fill((x + i as f32 * 14.0 * s, y - 1.0 * s, 11.0 * s, 3.0 * s), 1.5 * s, color);
    }
}
