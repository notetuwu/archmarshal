// The screens, their pictures and the pointer, from the system itself (GDI on Windows), for camera.rs. All of it in
// pixels as the screens have them (per-monitor DPI aware), so a scaled display makes no difference. Elsewhere there
// are none yet: the tool isn't offered there.

/// A screen: its place and size in pixels, and whether it's the main one.
#[derive(Clone, Copy, Debug)]
pub struct Monitor {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
    pub primary: bool,
}
/// Where the mouse is, and the place of the screen it's on (x, y, width, height).
pub struct At {
    pub px: i32,
    pub py: i32,
    pub screen: (i32, i32, i32, i32),
}

#[cfg(windows)]
mod win {
    use super::{At, Monitor};
    use windows::Win32::Foundation::{LPARAM, POINT, RECT};
    use windows::Win32::Graphics::Gdi::*;
    use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, MONITORINFOF_PRIMARY};
    use windows::core::BOOL;

    #[link(name = "user32")]
    unsafe extern "system" {
        fn SetThreadDpiAwarenessContext(context: isize) -> isize;
    }
    /// Runs `f` with this thread per-monitor DPI aware (V2), then as it was.
    fn aware<T>(f: impl FnOnce() -> T) -> T {
        let was = unsafe { SetThreadDpiAwarenessContext(-4) };
        let r = f();
        if was != 0 {
            unsafe { SetThreadDpiAwarenessContext(was) };
        }
        r
    }

    unsafe extern "system" fn each(m: HMONITOR, _: HDC, _: *mut RECT, out: LPARAM) -> BOOL {
        let out = unsafe { &mut *(out.0 as *mut Vec<Monitor>) };
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        if unsafe { GetMonitorInfoW(m, &mut info) }.as_bool() {
            let r = info.rcMonitor;
            out.push(Monitor {
                x: r.left,
                y: r.top,
                width: r.right - r.left,
                height: r.bottom - r.top,
                primary: info.dwFlags & MONITORINFOF_PRIMARY != 0,
            });
        }
        BOOL(1)
    }
    pub fn monitors() -> Vec<Monitor> {
        aware(|| {
            let mut out: Vec<Monitor> = vec![];
            let _ = unsafe { EnumDisplayMonitors(None, None, Some(each), LPARAM(&mut out as *mut _ as isize)) };
            out
        })
    }
    pub fn pointer() -> Option<At> {
        aware(|| {
            let mut p = POINT::default();
            unsafe { GetCursorPos(&mut p) }.ok()?;
            let m = unsafe { MonitorFromPoint(p, MONITOR_DEFAULTTONEAREST) };
            let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            if !unsafe { GetMonitorInfoW(m, &mut info) }.as_bool() {
                return None;
            }
            let r = info.rcMonitor;
            Some(At { px: p.x, py: p.y, screen: (r.left, r.top, r.right - r.left, r.bottom - r.top) })
        })
    }
    /// The screen's picture as RGB, row by row; None when it can't be read (a locked screen).
    pub fn grab(m: &Monitor) -> Option<Vec<u8>> {
        aware(|| unsafe {
            let screen = GetDC(None);
            if screen.is_invalid() {
                return None;
            }
            let dc = CreateCompatibleDC(Some(screen));
            let mut bmi = BITMAPINFO::default();
            bmi.bmiHeader = BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: m.width,
                biHeight: -m.height,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            };
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let out = match CreateDIBSection(Some(dc), &bmi, DIB_RGB_COLORS, &mut bits, None, 0) {
                Ok(bmp) if !bits.is_null() => {
                    let old = SelectObject(dc, bmp.into());
                    let ok = BitBlt(dc, 0, 0, m.width, m.height, Some(screen), m.x, m.y, SRCCOPY | CAPTUREBLT).is_ok();
                    let n = m.width as usize * m.height as usize;
                    let rgb = ok.then(|| {
                        let bgra = std::slice::from_raw_parts(bits as *const u8, n * 4);
                        let mut rgb = Vec::with_capacity(n * 3);
                        for p in bgra.chunks_exact(4) {
                            rgb.extend_from_slice(&[p[2], p[1], p[0]]);
                        }
                        rgb
                    });
                    SelectObject(dc, old);
                    let _ = DeleteObject(bmp.into());
                    rgb
                }
                _ => None,
            };
            let _ = DeleteDC(dc);
            ReleaseDC(None, screen);
            out
        })
    }
}
#[cfg(windows)]
pub use win::{grab, monitors, pointer};

#[cfg(not(windows))]
pub fn monitors() -> Vec<Monitor> {
    vec![]
}
#[cfg(not(windows))]
pub fn pointer() -> Option<At> {
    None
}
#[cfg(not(windows))]
pub fn grab(_: &Monitor) -> Option<Vec<u8>> {
    None
}
/// Whether the screen can be read here at all.
pub const CAN: bool = cfg!(windows);
