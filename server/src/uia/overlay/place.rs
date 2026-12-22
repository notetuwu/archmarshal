// Where the bubble goes: beside what it points at, on the side with room, or the lower right corner of the screen the
// person is on. And the line from it to a mark, as points along a curve; and the small questions of where a window and
// the mouse are.
use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromPoint};
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowRect, GetWindowTextW};

pub type Box4 = (i32, i32, i32, i32);

/// The part of that screen that programs may use (without the taskbar), and how big its things are drawn (1.5 at 150%).
pub fn screen_at(x: i32, y: i32) -> (RECT, f32) {
    #[link(name = "shcore")]
    unsafe extern "system" {
        fn GetDpiForMonitor(monitor: isize, kind: i32, x: *mut u32, y: *mut u32) -> i32;
    }
    unsafe {
        let m = MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST);
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let _ = GetMonitorInfoW(m, &mut info);
        let (mut dx, mut dy) = (96, 96);
        GetDpiForMonitor(m.0 as isize, 0, &mut dx, &mut dy);
        (info.rcWork, dx as f32 / 96.0)
    }
}

pub fn corner(screen: &RECT, w: i32, h: i32, gap: i32) -> (i32, i32) {
    (screen.right - w - gap, screen.bottom - h - gap)
}

/// Beside `marks`: right, left, under or over them, the first where it fits without covering one.
pub fn beside(marks: &[Box4], screen: &RECT, w: i32, h: i32, gap: i32) -> (i32, i32) {
    let Some(&(x, y, mw, mh)) = marks.first() else { return corner(screen, w, h, gap) };
    let (cx, cy) = (x + mw / 2, y + mh / 2);
    // (Under it first, a little to the left, as a note under what it's about; then over it, then beside it.)
    let tries = [
        (cx - w / 3, y + mh + gap),
        (cx - w / 3, y - gap - h),
        (x + mw + gap, cy - h / 2),
        (x - gap - w, cy - h / 2),
        corner(screen, w, h, gap / 2),
        (screen.left + gap / 2, screen.top + gap / 2),
    ];
    let keep =
        |(l, t): (i32, i32)| (l.min(screen.right - w).max(screen.left), t.min(screen.bottom - h).max(screen.top));
    let free = |&(l, t): &(i32, i32)| {
        marks.iter().all(|&(x, y, mw, mh)| l >= x + mw || l + w <= x || t >= y + mh || t + h <= y)
    };
    tries.into_iter().map(keep).find(free).unwrap_or_else(|| corner(screen, w, h, gap / 2))
}

/// The curve from the bubble's edge to the mark's, as points.
pub fn curve(bubble: Box4, mark: Box4) -> Vec<(f32, f32)> {
    let mid = |b: Box4| (b.0 as f32 + b.2 as f32 / 2.0, b.1 as f32 + b.3 as f32 / 2.0);
    let (b, m) = (mid(bubble), mid(mark));
    // (Out of the side that faces the mark more, into the one of the mark that faces the bubble.)
    let gap_x = (b.0 - m.0).abs() - (bubble.2 + mark.2) as f32 / 2.0;
    let gap_y = (b.1 - m.1).abs() - (bubble.3 + mark.3) as f32 / 2.0;
    let side = gap_x >= gap_y;
    let edge = |of: Box4, c: (f32, f32), to: (f32, f32)| {
        if side {
            (c.0 + (to.0 - c.0).signum() * of.2 as f32 / 2.0, c.1)
        } else {
            (c.0, c.1 + (to.1 - c.1).signum() * of.3 as f32 / 2.0)
        }
    };
    // (Out of the bubble a third along its edge, not its middle, so the line leans as a hand's does.)
    let lean = if side { (0.0, bubble.3 as f32 * -0.15) } else { (bubble.2 as f32 * (m.0 - b.0).signum() * 0.2, 0.0) };
    let p0 = edge(bubble, b, m);
    let (p0, p3) = ((p0.0 + lean.0, p0.1 + lean.1), edge(mark, m, b));
    let (along, across) = if side { ((p3.0 - p0.0), 0.0) } else { (0.0, (p3.1 - p0.1)) };
    let (p1, p2) = ((p0.0 + along * 0.55, p0.1 + across * 0.55), (p3.0 - along * 0.45, p3.1 - across * 0.45));
    let at = |t: f32| {
        let u = 1.0 - t;
        let (a, b, c, d) = (u * u * u, 3.0 * u * u * t, 3.0 * u * t * t, t * t * t);
        (a * p0.0 + b * p1.0 + c * p2.0 + d * p3.0, a * p0.1 + b * p1.1 + c * p2.1 + d * p3.1)
    };
    (0..=40).map(|i| at(i as f32 / 40.0)).collect()
}

/// Whether Archmarshal's own window is the one in front: it shows the answer itself.
pub fn own_in_front(brand: &str) -> bool {
    let mut buf = [0u16; 200];
    let n = unsafe { GetWindowTextW(GetForegroundWindow(), &mut buf) }.max(0) as usize;
    !brand.is_empty() && String::from_utf16_lossy(&buf[..n]).trim().ends_with(brand)
}

pub fn low(l: LPARAM) -> (i32, i32) {
    ((l.0 & 0xffff) as i16 as i32, ((l.0 >> 16) & 0xffff) as i16 as i32)
}
pub fn on_x(x: Box4, (px, py): (i32, i32)) -> bool {
    px >= x.0 && px < x.0 + x.2 && py >= x.1 && py < x.1 + x.3
}
pub fn corner_of(hwnd: HWND) -> (i32, i32) {
    let mut r = RECT::default();
    let _ = unsafe { GetWindowRect(hwnd, &mut r) };
    (r.left, r.top)
}

#[test]
fn the_bubble_never_covers_what_it_points_at() {
    let screen = RECT { left: 0, top: 0, right: 1920, bottom: 1040 };
    for m in [(10, 10, 80, 30), (1800, 900, 100, 40), (900, 500, 60, 30), (0, 0, 1900, 40), (0, 1000, 60, 40)] {
        let (x, y) = beside(&[m], &screen, 380, 200, 60);
        assert!(x >= 0 && y >= 0 && x + 380 <= 1920 && y + 200 <= 1040, "on the screen: {m:?}");
        assert!(x >= m.0 + m.2 || x + 380 <= m.0 || y >= m.1 + m.3 || y + 200 <= m.1, "clear of it: {m:?}");
        let line = curve((x, y, 380, 200), m);
        let end = line.last().unwrap();
        assert!(end.0 >= m.0 as f32 - 1.0 && end.0 <= (m.0 + m.2) as f32 + 1.0, "ends at it: {m:?}");
    }
}
