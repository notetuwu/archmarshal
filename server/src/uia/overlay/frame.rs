// One frame of what's over the screen, sixty times a second while something moves: whether the island and the bubble
// are wanted (only while Archmarshal isn't in front), their fading in and out, the screen they're on (the mouse's: they
// glide over when it goes to another), the island at its bottom, the bubble over it or beside what it points at, and
// the marks' lines.
use super::place::{Box4, beside, own_in_front, screen_at};
use super::plain::plain;
use super::scene::{Scene, scene};
use super::window::State;
use super::{canvas, draw, ink, island};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::UI::WindowsAndMessaging::*;

/// How long the island stays after a turn ended.
const LINGER: Duration = Duration::from_secs(6);

/// A step of a glide towards a place; whether it's there.
fn glide(now: &mut Option<(f32, f32)>, to: (i32, i32)) -> bool {
    let to = (to.0 as f32, to.1 as f32);
    let p = now.get_or_insert(to);
    *p = (p.0 + (to.0 - p.0) * 0.22, p.1 + (to.1 - p.1) * 0.22);
    if (p.0 - to.0).abs() < 1.0 && (p.1 - to.1).abs() < 1.0 {
        *p = to;
        return true;
    }
    false
}

fn mouse_screen() -> (RECT, f32) {
    let mut p = POINT::default();
    let _ = unsafe { GetCursorPos(&mut p) };
    screen_at(p.x, p.y)
}

pub fn tick(st: &mut State) {
    let sc: Scene = {
        let mut s = scene();
        if s.until.is_some_and(|t| t < Instant::now()) {
            (s.until, s.version) = (None, s.version + 1);
            s.marks.clear();
        }
        if s.chat.is_none() && s.talk.is_none() && st.bubble_fade.now == 0.0 && st.island_fade.now == 0.0 {
            return;
        }
        s.clone()
    };
    let any = (sc.chat.is_some() || sc.talk.is_some()) && !sc.hidden && !own_in_front(&sc.look.brand);
    st.bubble_fade.on = any && !sc.closed && !sc.text.trim().is_empty();
    let lingers = sc.done.is_some_and(|t| t.elapsed() < LINGER);
    st.island_fade.on = any && (sc.busy || sc.talk.is_some() || lingers || st.bubble_fade.on);
    let fading = st.bubble_fade.step() | st.island_fade.step();
    if st.bubble_fade.now == 0.0 && st.island_fade.now == 0.0 && !fading {
        if st.screen.take().is_some() {
            scene().close_at = None;
            for w in [st.bubble, st.layer, st.island] {
                let _ = unsafe { ShowWindow(w, SW_HIDE) };
            }
            (st.size, st.moved, st.typed, st.island_at, st.bubble_at) = (None, None, String::new(), None, None);
        }
        return;
    }
    // (The mouse's screen; while it points at something, the screen of what it points at.)
    if !st.dragging && sc.marks.is_empty() {
        st.screen = Some(mouse_screen());
    }
    let (screen, s) = *st.screen.get_or_insert_with(mouse_screen);
    if st.through != sc.through {
        st.through = sc.through;
        let bit = WS_EX_TRANSPARENT.0 as isize;
        unsafe {
            let ex = GetWindowLongPtrW(st.bubble, GWL_EXSTYLE);
            SetWindowLongPtrW(st.bubble, GWL_EXSTYLE, if sc.through { ex | bit } else { ex & !bit });
        }
    }
    let t = st.born.map_or(0.0, |b| b.elapsed().as_secs_f32());
    let mut above = screen.bottom - (16.0 * s) as i32;
    if st.island_fade.now > 0.0
        && let Some(i) = island::island(&sc, t, s)
    {
        let x = (screen.left + screen.right - i.size.0) / 2;
        let rise = ((1.0 - st.island_fade.now) * 18.0 * s) as i32;
        let y = screen.bottom - i.size.1 - (16.0 * s) as i32 + rise;
        glide(&mut st.island_at, (x, y));
        let (gx, gy) = st.island_at.map_or((x, y), |p| (p.0 as i32, p.1 as i32));
        i.canvas.show(st.island, gx - i.edge, gy - i.edge, st.island_fade.alpha());
        st.buttons = i.buttons;
        above = gy - (12.0 * s) as i32;
        show(st.island);
    }
    let more;
    (st.typed, st.fresh, more) = st.typing.step(&plain(&sc.text), sc.look.words, Instant::now());
    if st.bubble_fade.now == 0.0 || st.dragging {
        return;
    }
    if st.marked != sc.marked {
        // (Something new to show: at its own place, and a step's words from their start.)
        (st.marked, st.moved, st.up) = (sc.marked, None, (!sc.marks.is_empty()).then_some(0.0));
    }
    st.grown = sc.marked.map_or(1.0, |t| (t.elapsed().as_secs_f32() / ink::time(&sc.marks)).min(1.0));
    put(st, &sc, (screen, s), above, fading || more);
    st.drawn = sc.version;
}

fn show(w: HWND) {
    if !unsafe { IsWindowVisible(w) }.as_bool() {
        let _ = unsafe { ShowWindow(w, SW_SHOWNOACTIVATE) };
    }
}

/// The bubble (and the marks); `changing`: drawn again even when nothing of it is new.
fn put(st: &mut State, sc: &Scene, (screen, s): (RECT, f32), above: i32, changing: bool) {
    let settled = st.drawn == sc.version && !st.size_changing && st.grown >= 1.0 && st.bubble_glided;
    if settled && !changing {
        return;
    }
    let marks: Vec<Box4> = sc.marks.iter().map(|m| m.at).collect();
    let (screen, s) = marks.first().map_or((screen, s), |m| screen_at(m.0, m.1));
    // (No higher than the screen has room for: above the island, or half the screen beside what it points at.)
    let most = if marks.is_empty() {
        (above - screen.top) as f32 - 24.0 * s
    } else {
        (screen.bottom - screen.top) as f32 * 0.45
    };
    let Some(b) = draw::bubble(&sc.look, &sc.head, (&st.typed, &st.fresh), st.up, st.size, most, s) else { return };
    st.size_changing = b.now != b.size;
    st.size = Some(b.now);
    let full = plain(&sc.text);
    // (Beside what it points at, placed as it'll be once all its words are there, so it grows where it stands.)
    let whole = if marks.is_empty() || st.typed.len() == full.len() {
        None
    } else {
        draw::bubble(&sc.look, &sc.head, (&full, &[]), st.up, None, most, s)
    };
    let (w, h) = whole.map_or(b.size, |f| f.size);
    let to = st.moved.unwrap_or_else(|| {
        if marks.is_empty() {
            ((screen.left + screen.right - b.now.0) / 2, above - b.now.1)
        } else {
            beside(&marks, &screen, w, h, (110.0 * s) as i32)
        }
    });
    // (Kept whole on the screen.)
    let to = (
        to.0.clamp(screen.left, (screen.right - b.now.0).max(screen.left)),
        to.1.clamp(screen.top, (screen.bottom - b.now.1).max(screen.top)),
    );
    st.bubble_glided = glide(&mut st.bubble_at, to);
    let (x, y) = st.bubble_at.map_or(to, |p| (p.0 as i32, p.1 as i32));
    let rise = ((1.0 - st.bubble_fade.now) * 12.0 * s) as i32;
    let shadow = (super::surface::SHADOW * s).round() as i32;
    (st.x, st.room) = (b.x, b.room);
    let alpha = st.bubble_fade.alpha();
    b.canvas.show(st.bubble, x - shadow, y - shadow + rise, alpha);
    scene().close_at = Some((x - shadow + b.x.0 + b.x.2 / 2, y - shadow + b.x.1 + b.x.3 / 2));
    show(st.bubble);
    if marks.is_empty() {
        if let Some(c) = canvas::Canvas::new(1, 1) {
            c.show(st.layer, x, y, 0);
        }
    } else if let Some((c, l, t)) = ink::draw(&sc.look, &sc.marks, (x, y, w, h), st.grown, s) {
        c.show(st.layer, l, t, alpha);
        show(st.layer);
    }
}
