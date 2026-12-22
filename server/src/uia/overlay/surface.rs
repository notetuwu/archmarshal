// What the bubble and the island at the bottom are made of, so they belong together: a dark, nearly solid surface with
// a thin light edge and a wide soft shadow, whatever is behind it on the screen.
use super::canvas::{At, Canvas};

pub const GROUND: u32 = 0xf71b_1a1c;
const EDGE: u32 = 0x24ff_ffff;
pub const SOFT: u32 = 0xff9d_9a9d;
pub const BRIGHT: u32 = 0xfff0_eeee;
/// A round button's ground, and the empty part of a bar.
pub const FAINT: u32 = 0x1cff_ffff;

/// The room around for the shadow, before scaling.
pub const SHADOW: f32 = 28.0;
/// How dark the shadow is at the surface's edge, of 255, and how far down it falls.
const DARK: f32 = 66.0;
const FALLS: f32 = 6.0;

pub fn surface(c: &Canvas, (x, y, w, h): At, r: f32, s: f32) {
    let wide = ((SHADOW - FALLS) * s).round();
    // (Many thin layers, thinner the further out: it fades like a blurred one, with no edge of its own.)
    let mut owed = 0.0;
    for i in (0..wide as i32).rev() {
        let g = i as f32;
        owed += 2.0 * DARK / wide * (1.0 - g / wide);
        let now = owed.floor();
        if now >= 1.0 {
            owed -= now;
            c.fill((x - g, y - g + FALLS * s, w + g * 2.0, h + g * 2.0), r + g, (now as u32) << 24);
        }
    }
    c.fill((x, y, w, h), r, GROUND);
    c.outline((x + 0.5, y + 0.5, w - 1.0, h - 1.0), r, EDGE, s.max(1.0));
}
