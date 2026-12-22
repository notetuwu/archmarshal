// The island at the bottom of the screen, as a dark capsule: what's going on in soft grey words ("Talk or type" while
// it waits, "Thinking…", a step's label), the microphone's level bars (they move while it listens; pressed, it's muted
// or not), and a round white button that stops what it does, or ends it when it does nothing. What the buttons do is
// acts.rs.
use super::acts::Press;
use super::canvas::Canvas;
use super::place::Box4;
use super::scene::Scene;

const GROUND: u32 = 0xf21c_1c1f;
const EDGE: u32 = 0x33ff_ffff;
const SOFT: u32 = 0xff9a_9aa0;
const BRIGHT: u32 = 0xffec_ecee;
const BUTTON: u32 = 0xfff2_f2f2;
const DARK: u32 = 0xff1c_1c1f;

pub struct Island {
    pub canvas: Canvas,
    pub size: (i32, i32),
    /// The capsule's corner in the picture (around it is its shadow).
    pub edge: i32,
    pub buttons: Vec<(Box4, Press)>,
}

/// What it says, and whether it's busy saying it (brighter, with dots that come and go).
fn words(sc: &Scene) -> (String, bool) {
    match &sc.talk {
        _ if sc.busy => (sc.doing.clone(), true),
        Some(t) if t.muted => ("Muted".into(), false),
        Some(t) if t.kind == "speaking" => ("Speaking".into(), true),
        Some(t) if t.kind == "hearing" && !t.words.is_empty() => (t.words.clone(), true),
        Some(_) => ("Talk or type".into(), false),
        None => ("Done".into(), false),
    }
}

/// `t`: seconds, for what moves.
pub fn island(sc: &Scene, t: f32, s: f32) -> Option<Island> {
    let (mut said, busy) = words(sc);
    if busy && sc.busy {
        said.push_str(&".".repeat(1 + (t * 2.5) as usize % 3));
    }
    let size = (14.0 * s).round();
    let probe = Canvas::new(1, 1)?;
    let text_w = probe.measure(&said, size, 360.0 * s, false).0.clamp(150.0 * s, 360.0 * s);
    let talk = sc.talk.as_ref();
    let (h, pad, bars_w) = ((44.0 * s).round(), 20.0 * s, if talk.is_some() { 64.0 * s } else { 0.0 });
    let w = (pad + text_w + 12.0 * s + bars_w + h - 6.0 * s).round();
    let edge = (14.0 * s).round();
    let c = Canvas::new((w + edge * 2.0) as i32, (h + edge * 2.0) as i32)?;
    for i in 1..edge as i32 {
        let g = i as f32;
        c.fill((edge - g, edge - g * 0.3, w + g * 2.0, h + g * 1.5), h / 2.0 + g, 0x0900_0000);
    }
    c.fill((edge, edge, w, h), h / 2.0, GROUND);
    c.outline((edge + 0.5, edge + 0.5, w - 1.0, h - 1.0), h / 2.0, EDGE, 1.0);
    let cy = edge + h / 2.0;
    let text_at = (edge + pad, cy - size * 0.72, text_w + 4.0, size * 1.6);
    c.text(&said, text_at, 0.0, size, false, if busy { BRIGHT } else { SOFT });
    let mut buttons = vec![];
    let mut x = edge + pad + text_w + 12.0 * s;
    if let Some(tk) = talk {
        // (The microphone, crossed out when muted: pressed, it's muted or not.)
        let (mx, color) = (x + 14.0 * s, if tk.muted { SOFT } else { BRIGHT });
        c.outline((mx - 3.5 * s, cy - 9.0 * s, 7.0 * s, 11.0 * s), 3.5 * s, color, 1.7 * s);
        let arc: Vec<(f32, f32)> = (0..=12)
            .map(|i| {
                let a = std::f32::consts::PI * i as f32 / 12.0;
                (mx - a.cos() * 6.0 * s, cy - 2.0 * s + a.sin() * 5.5 * s)
            })
            .collect();
        c.line(&arc, color, 1.7 * s);
        c.line(&[(mx, cy + 3.5 * s), (mx, cy + 7.5 * s)], color, 1.7 * s);
        if tk.muted {
            c.line(&[(mx - 7.0 * s, cy - 9.0 * s), (mx + 7.0 * s, cy + 8.0 * s)], color, 1.7 * s);
        }
        let x = x + 30.0 * s;
        // (Four bars: still and low when muted, moving while it listens or hears.)
        let live =
            !tk.muted && matches!(tk.kind.as_str(), "listening" | "hearing" | "speaking" | "thinking" | "getting");
        let strength = if tk.kind == "hearing" { 1.0 } else { 0.45 };
        for i in 0..4 {
            let wave = if live { ((t * 7.0 + i as f32 * 1.3).sin() * 0.5 + 0.5) * strength } else { 0.0 };
            let bh = (4.0 + wave * 10.0) * s;
            let bx = x + 4.0 * s + i as f32 * 6.0 * s;
            c.fill((bx, cy - bh / 2.0, 3.0 * s, bh), 1.5 * s, if tk.muted { SOFT } else { BRIGHT });
        }
        let from = x - 30.0 * s;
        buttons.push(((from as i32, edge as i32, bars_w as i32, h as i32), Press::Mute));
    }
    if talk.is_some() {
        x += bars_w;
    }
    // The round button: a square to stop while it works or speaks, an X to end it when it doesn't.
    let d = h - 12.0 * s;
    let (bx, by) = (x, cy - d / 2.0);
    c.fill((bx, by, d, d), d / 2.0, BUTTON);
    let (mx, my) = (bx + d / 2.0, cy);
    let working = sc.busy || talk.is_some_and(|t| t.replying);
    if working {
        c.fill((mx - 5.5 * s, my - 5.5 * s, 11.0 * s, 11.0 * s), 2.5 * s, DARK);
    } else {
        let a = 4.5 * s;
        c.line(&[(mx - a, my - a), (mx + a, my + a)], DARK, 2.0 * s);
        c.line(&[(mx - a, my + a), (mx + a, my - a)], DARK, 2.0 * s);
    }
    let kind = if working { Press::Stop } else { Press::End };
    buttons.push(((bx as i32, edge as i32, d as i32 + (6.0 * s) as i32, h as i32), kind));
    Some(Island { canvas: c, size: (w as i32, h as i32), edge: edge as i32, buttons })
}
