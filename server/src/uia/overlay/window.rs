// The windows over everything else, on one thread of their own (as the stop key's, hotkey.rs: windows need a message
// loop, which the server's thread isn't): the island at the bottom, the bubble over it (dragged, scrolled, closed), and
// the layer with the marks, which the mouse goes through. None ever takes the keyboard from the program the person is
// in. What they show, frame by frame, is frame.rs.
use super::acts::{Press, press};
use super::place::{Box4, corner_of, low, on_x, screen_at};
use super::scene::close;
use super::typing::{Fresh, Typing};
use super::{canvas, draw, frame};
use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Instant;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::w;

static STARTED: AtomicBool = AtomicBool::new(false);

pub fn start() {
    if !STARTED.swap(true, Ordering::SeqCst) {
        std::thread::Builder::new().name("speech bubble".into()).spawn(|| crate::uia::aware(run)).ok();
    }
}

/// How much of a window shows (0 to 1), on its way to shown or not.
#[derive(Default)]
pub struct Fade {
    pub now: f32,
    pub on: bool,
}
impl Fade {
    /// A step nearer; whether it's still on its way.
    pub fn step(&mut self) -> bool {
        let to = if self.on { 1.0 } else { 0.0 };
        self.now += (to - self.now) * if self.on { 0.28 } else { 0.35 };
        if (to - self.now).abs() < 0.02 {
            self.now = to;
        }
        self.now != to
    }
    pub fn alpha(&self) -> u8 {
        (self.now * 255.0) as u8
    }
}

#[derive(Default)]
pub struct State {
    pub bubble: HWND,
    pub layer: HWND,
    pub island: HWND,
    pub bubble_fade: Fade,
    pub island_fade: Fade,
    /// The screen it shows on (the one the mouse was on when it came), kept until it's all gone.
    pub screen: Option<(RECT, f32)>,
    pub drawn: u64,
    pub grown: f32,
    /// The bubble's size as drawn last (it grows towards its words' size).
    pub size: Option<(i32, i32)>,
    pub x: Box4,
    /// How far it's scrolled (None: at the end) and can be.
    pub up: Option<f32>,
    pub room: f32,
    /// Where the person dragged it to, until it points at something else.
    pub moved: Option<(i32, i32)>,
    pub marked: Option<Instant>,
    pub dragging: bool,
    pub typing: Typing,
    /// What the bubble shows of its words now.
    pub typed: String,
    /// Those of them still coming in.
    pub fresh: Vec<Fresh>,
    pub through: bool,
    /// The bubble is still growing to its words' size.
    pub size_changing: bool,
    pub buttons: Vec<(Box4, Press)>,
    pub born: Option<Instant>,
    /// Where the island and the bubble are on their glide to their places.
    pub island_at: Option<(f32, f32)>,
    pub bubble_at: Option<(f32, f32)>,
    pub bubble_glided: bool,
}
thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

fn run() {
    canvas::begin();
    unsafe {
        let class = WNDCLASSEXW {
            cbSize: size_of::<WNDCLASSEXW>() as u32,
            lpfnWndProc: Some(wndproc),
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            lpszClassName: w!("ArchmarshalBubble"),
            ..Default::default()
        };
        RegisterClassExW(&class);
        let base = WS_EX_LAYERED | WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
        let make = |ex| CreateWindowExW(ex, class.lpszClassName, None, WS_POPUP, 0, 0, 1, 1, None, None, None, None);
        let (Ok(layer), Ok(bubble), Ok(island)) = (make(base | WS_EX_TRANSPARENT), make(base), make(base)) else {
            return;
        };
        STATE
            .with_borrow_mut(|s| (s.layer, s.bubble, s.island, s.born) = (layer, bubble, island, Some(Instant::now())));
        SetTimer(Some(bubble), 1, 16, None);
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
            DispatchMessageW(&msg);
        }
    }
}

fn at(hwnd: HWND, lp: LPARAM) -> (i32, i32) {
    let (p, c) = (low(lp), corner_of(hwnd));
    (p.0 - c.0, p.1 - c.1)
}

unsafe extern "system" fn wndproc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    // (A message that comes while another is being handled, as moving a window sends some, goes the usual way.)
    let mine = STATE.with(|s| {
        let mut st = s.try_borrow_mut().ok()?;
        if msg == WM_MOUSEACTIVATE {
            return Some(MA_NOACTIVATE as isize);
        }
        if hwnd == st.island {
            match msg {
                WM_NCHITTEST => return Some(HTCLIENT as isize),
                WM_LBUTTONUP => {
                    let p = low(lp);
                    let hit = st.buttons.iter().find(|(b, _)| on_x(*b, p)).map(|(_, k)| *k);
                    drop(st);
                    hit.map(press);
                }
                _ => return None,
            }
            return Some(0);
        }
        if hwnd != st.bubble {
            return None;
        }
        match msg {
            WM_TIMER => frame::tick(&mut st),
            WM_NCHITTEST => {
                return Some(if on_x(st.x, at(hwnd, lp)) { HTCLIENT } else { HTCAPTION } as isize);
            }
            WM_LBUTTONUP if on_x(st.x, low(lp)) => close(),
            WM_MOUSEWHEEL => {
                let by = (wp.0 >> 16) as i16 as f32 * 0.5;
                let up = (st.up.unwrap_or(st.room) - by).clamp(0.0, st.room);
                st.up = (up < st.room).then_some(up);
                st.drawn = 0;
            }
            WM_ENTERSIZEMOVE => st.dragging = true,
            WM_EXITSIZEMOVE => {
                let (x, y) = corner_of(hwnd);
                let shadow = (super::surface::SHADOW * screen_at(x, y).1).round() as i32;
                (st.moved, st.dragging, st.drawn) = (Some((x + shadow, y + shadow)), false, 0);
            }
            _ => return None,
        }
        Some(0)
    });
    match mine {
        Some(r) => LRESULT(r),
        None => unsafe { DefWindowProcW(hwnd, msg, wp, lp) },
    }
}
