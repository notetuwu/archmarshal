// What's drawn on the screen: a thin line that grows out of the bubble and bends over to the control, then a thin
// outline that runs round it; or, when asked, a hand's underline, cross, arrow or strokes of the model's own.
use super::canvas::Canvas;
use super::place::{Box4, curve};
use super::scene::{How, Look, Mark};

type Stroke = Vec<(f32, f32)>;

/// A hand's slow wandering, -1 to 1: the same for the same seed.
fn shake(seed: f32, t: f32) -> f32 {
    ((t * 2.3 + seed).sin() + (t * 5.1 + seed * 1.7).sin() * 0.5) / 1.5
}

/// Round the control's edge, from the middle of the side the line comes in at, all the way round.
fn outline((x, y, w, h): (f32, f32, f32, f32), from: (f32, f32), r: f32) -> Stroke {
    let r = r.min(w / 2.0).min(h / 2.0);
    let mut ring: Stroke = vec![];
    let corner = |cx: f32, cy: f32, start: f32| {
        (0..=6).map(move |i| {
            let a = (start + i as f32 * 15.0).to_radians();
            (cx + a.cos() * r, cy + a.sin() * r)
        })
    };
    ring.extend(corner(x + w - r, y + h - r, 0.0));
    ring.extend(corner(x + r, y + h - r, 90.0));
    ring.extend(corner(x + r, y + r, 180.0));
    ring.extend(corner(x + w - r, y + r, 270.0));
    // (Points along the sides too, so the trace starts where the line comes in and runs round at an even pace.)
    let mut even: Stroke = vec![];
    for (k, a) in ring.iter().enumerate() {
        let b = ring[(k + 1) % ring.len()];
        let n = ((b.0 - a.0).hypot(b.1 - a.1) / 6.0).ceil().max(1.0) as usize;
        even.extend((0..n).map(|i| (a.0 + (b.0 - a.0) * i as f32 / n as f32, a.1 + (b.1 - a.1) * i as f32 / n as f32)));
    }
    let mut ring = even;
    let near = |p: &(f32, f32)| (p.0 - from.0).hypot(p.1 - from.1);
    let start = (0..ring.len()).min_by(|a, b| near(&ring[*a]).total_cmp(&near(&ring[*b]))).unwrap_or(0);
    ring.rotate_left(start);
    ring.push(ring[0]);
    ring
}

/// The model's own points, smooth through them.
pub fn smooth(points: &[(f32, f32)]) -> Stroke {
    if points.len() < 3 {
        return points.to_vec();
    }
    let at = |i: isize| points[i.clamp(0, points.len() as isize - 1) as usize];
    let through = |a: f32, b: f32, c: f32, d: f32, t: f32| {
        0.5 * (2.0 * b
            + (c - a) * t
            + (2.0 * a - 5.0 * b + 4.0 * c - d) * t * t
            + (3.0 * b - a - 3.0 * c + d) * t * t * t)
    };
    let mut out = vec![];
    for i in 0..points.len() as isize - 1 {
        let (a, b, c, d) = (at(i - 1), at(i), at(i + 1), at(i + 2));
        let steps = (0..12).map(|k| k as f32 / 12.0);
        out.extend(steps.map(|t| (through(a.0, b.0, c.0, d.0, t), through(a.1, b.1, c.1, d.1, t))));
    }
    out.push(at(points.len() as isize - 1));
    out
}

/// A straight stroke as a hand makes it.
fn straight(a: (f32, f32), b: (f32, f32), seed: f32, s: f32) -> Stroke {
    let mix = |t: f32| (a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t + shake(seed, t * 1.5) * 1.8 * s);
    (0..=24).map(|i| mix(i as f32 / 24.0)).collect()
}

/// All the strokes of one mark, in the order they're drawn.
pub fn strokes(m: &Mark, bubble: Box4, s: f32) -> Vec<Stroke> {
    let seed = (m.at.2 * 31 + m.at.3 * 17) as f32 * 0.37;
    let gap = 4.0 * s;
    let (x, y, w, h) = (m.at.0 as f32 - gap, m.at.1 as f32 - gap, m.at.2 as f32 + gap * 2.0, m.at.3 as f32 + gap * 2.0);
    match m.how {
        How::Free => m.path.iter().map(|p| smooth(p)).collect(),
        How::Point | How::Arrow => {
            let line = curve(bubble, (x as i32, y as i32, w as i32, h as i32));
            let end = *line.last().unwrap_or(&(x, y));
            if m.how == How::Arrow {
                return vec![line];
            }
            vec![line, outline((x, y, w, h), end, 6.0 * s)]
        }
        How::Underline => {
            let low = y + h;
            vec![straight((x, low), (x + w + 2.0 * s, low - 1.0 * s), seed, s)]
        }
        How::Cross => vec![straight((x, y), (x + w, y + h), seed, s), straight((x + w, y), (x, y + h), seed + 2.0, s)],
    }
}

/// How long it takes to draw, in seconds.
pub fn time(marks: &[Mark]) -> f32 {
    (marks.len() as f32 * 0.6).clamp(0.1, 2.5)
}

/// The drawing so far, as a picture and its place on the screen. `grown`: how much of it is drawn, 0 to 1.
pub fn draw(look: &Look, marks: &[Mark], bubble: Box4, grown: f32, s: f32) -> Option<(Canvas, i32, i32)> {
    let all: Vec<Vec<Stroke>> = marks.iter().map(|m| strokes(m, bubble, s)).collect();
    let points = || all.iter().flatten().flatten();
    let edge = 30.0 * s;
    let left = (points().map(|p| p.0).reduce(f32::min)? - edge).floor();
    let top = (points().map(|p| p.1).reduce(f32::min)? - edge).floor();
    let right = points().map(|p| p.0).reduce(f32::max)? + edge;
    let bottom = points().map(|p| p.1).reduce(f32::max)? + edge;
    let c = Canvas::new((right - left) as i32, (bottom - top) as i32)?;
    // (Eased: quick out of the bubble, slowing as it arrives.)
    let eased = 1.0 - (1.0 - grown).powi(3);
    let mut rest = (points().count() as f32 * eased).ceil() as usize;
    for (i, mark) in all.iter().enumerate() {
        for stroke in mark {
            let here: Stroke = stroke.iter().take(rest).map(|p| (p.0 - left, p.1 - top)).collect();
            rest -= here.len();
            if here.len() < 2 {
                continue;
            }
            let under: Stroke = here.iter().map(|p| (p.0, p.1 + 1.0 * s)).collect();
            c.line(&under, 0x4000_0000, 3.6 * s);
            c.line(&here, look.accent, 2.6 * s);
        }
        if all.len() > 1 && grown >= 1.0 {
            let (m, d) = (marks[i].at, 20.0 * s);
            let (bx, by) = (m.0 as f32 - left - d * 0.75, m.1 as f32 - top - d * 0.75);
            c.fill((bx, by, d, d), d / 2.0, look.accent);
            let n = (i + 1).to_string();
            c.text(
                &n,
                (bx + d * if n.len() > 1 { 0.12 } else { 0.27 }, by + d * 0.08, d * 1.3, d),
                0.0,
                12.0 * s,
                true,
                look.accent_ink,
            );
        }
    }
    Some((c, left as i32, top as i32))
}

#[test]
fn the_line_ends_at_the_control_and_the_outline_goes_round_it() {
    for m in [(500, 500, 80, 24), (100, 100, 400, 30), (1500, 900, 30, 300)] {
        let mark = Mark { at: m, how: How::Point, path: vec![] };
        let bubble = (800, 700, 300, 60);
        let all = strokes(&mark, bubble, 1.0);
        let (end, ring) = (*all[0].last().unwrap(), &all[1]);
        let near = |p: (f32, f32)| ring.iter().map(|q| (q.0 - p.0).hypot(q.1 - p.1)).fold(f32::MAX, f32::min);
        assert!(near(end) < 8.0, "{m:?}: the line meets the outline");
        assert!(
            ring.iter()
                .all(|p| p.0 < m.0 as f32 || p.0 > (m.0 + m.2) as f32 || p.1 < m.1 as f32 || p.1 > (m.1 + m.3) as f32),
            "{m:?}: the outline is outside it"
        );
    }
}
