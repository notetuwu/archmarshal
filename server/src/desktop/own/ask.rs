// What the page's top bar asks of its window (src/App/TopBar/host.ts): its three buttons, and being dragged; and
// opening a link to another site in the default browser.
use std::io::{Read, Write};
use windows062::Win32::Foundation::*;
use windows062::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
use windows062::Win32::UI::WindowsAndMessaging::*;

/// What the page asks of the window: "min", "max" (or back), "close", "top" (its top edge is being
/// dragged), "drag" (the bar is), "state".
pub fn ask(hwnd: HWND, what: &str) {
    // SAFETY: the window is this thread's own. (Posted, not done here: the page's message is still being handled.)
    unsafe {
        let command = |c: u32| {
            let _ = PostMessageW(Some(hwnd), WM_SYSCOMMAND, WPARAM(c as usize), LPARAM(0));
        };
        match what {
            "min" => command(SC_MINIMIZE),
            "max" => command(if IsZoomed(hwnd).as_bool() { SC_RESTORE } else { SC_MAXIMIZE }),
            "close" => command(SC_CLOSE),
            "top" | "drag" => {
                let mut at = POINT::default();
                let _ = GetCursorPos(&mut at);
                let _ = ReleaseCapture();
                let part = if what == "top" { HTTOP } else { HTCAPTION };
                let at = LPARAM(((at.y as u16 as u32) << 16 | at.x as u16 as u32) as isize);
                let _ = PostMessageW(Some(hwnd), WM_NCLBUTTONDOWN, WPARAM(part as usize), at);
            }
            "state" => {
                let _ = PostMessageW(Some(hwnd), WM_APP, WPARAM(0), LPARAM(0));
            }
            _ => {}
        }
    }
}
/// Asks the server to open an address in the default browser (POST /api/desktop/open).
pub fn outside(port: u16, url: String) {
    std::thread::spawn(move || {
        let body = serde_json::json!({ "url": url }).to_string();
        let Ok(mut s) = std::net::TcpStream::connect(("127.0.0.1", port)) else { return };
        let _ = write!(
            s,
            "POST /api/desktop/open HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        let _ = s.read(&mut [0u8; 64]);
    });
}
