// The page in the app's own window: WebView2 with a profile of its own. It may use the microphone and show notes (it's
// Archmarshal's own page; any other is asked about, as in a browser), its links to other sites go to the default
// browser through the server, and when the server isn't there yet it's asked again.
use super::{ask, menu};
use std::path::Path;
use std::sync::mpsc;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::*;
use windows062::Win32::Foundation::{COLORREF, E_POINTER, HWND, RECT};
use windows062::Win32::UI::WindowsAndMessaging::{GetClientRect, SetTimer, SetWindowTextW};
use windows062::core::{HSTRING, Interface, PCWSTR, PWSTR};

pub struct Web {
    controller: ICoreWebView2Controller,
    view: ICoreWebView2,
    home: String,
}
/// A text WebView2 hands out through a pointer.
pub unsafe fn text(get: impl FnOnce(*mut PWSTR) -> windows062::core::Result<()>) -> String {
    let mut p = PWSTR::null();
    get(&mut p).map(|()| take_pwstr(p)).unwrap_or_default()
}
impl Web {
    pub fn new(hwnd: HWND, port: u16, profile: &Path, bg: COLORREF) -> webview2_com::Result<Web> {
        let home = format!("http://127.0.0.1:{port}/");
        let (tx, rx) = mpsc::channel();
        let dir = HSTRING::from(profile.as_os_str());
        CreateCoreWebView2EnvironmentCompletedHandler::wait_for_async_operation(
            Box::new(move |done| unsafe {
                CreateCoreWebView2EnvironmentWithOptions(PCWSTR::null(), &dir, None, &done).map_err(Error::WindowsError)
            }),
            Box::new(move |code, env| {
                code?;
                let _ = tx.send(env.ok_or_else(|| windows062::core::Error::from(E_POINTER))?);
                Ok(())
            }),
        )?;
        let env = rx.recv().map_err(|_| Error::TaskCanceled)?;
        let (tx, rx) = mpsc::channel();
        CreateCoreWebView2ControllerCompletedHandler::wait_for_async_operation(
            Box::new(move |done| unsafe { env.CreateCoreWebView2Controller(hwnd, &done).map_err(Error::WindowsError) }),
            Box::new(move |code, c| {
                code?;
                let _ = tx.send(c.ok_or_else(|| windows062::core::Error::from(E_POINTER))?);
                Ok(())
            }),
        )?;
        let controller = rx.recv().map_err(|_| Error::TaskCanceled)?;
        // SAFETY: WebView2's own calls, all on the thread its window is on.
        let view = unsafe {
            if let Ok(c) = controller.cast::<ICoreWebView2Controller2>() {
                let _ = c.SetDefaultBackgroundColor(COREWEBVIEW2_COLOR {
                    A: 255,
                    R: bg.0 as u8,
                    G: (bg.0 >> 8) as u8,
                    B: (bg.0 >> 16) as u8,
                });
            }
            let view = controller.CoreWebView2()?;
            let s = view.Settings()?;
            let _ = s.SetIsStatusBarEnabled(false);
            // (The page's top bar says in its styles where the window can be dragged: `app-region: drag`.)
            s.cast::<ICoreWebView2Settings9>()?.SetIsNonClientRegionSupportEnabled(true)?;
            listen(&view, hwnd, port, &home)?;
            // (An older WebView2 without it keeps its own menu there.)
            let _ = menu::listen(&view);
            view.Navigate(&HSTRING::from(&home))?;
            view
        };
        Ok(Web { controller, view, home })
    }

    pub fn fit(&self, hwnd: HWND) {
        let mut r = RECT::default();
        // SAFETY: as above.
        unsafe {
            if GetClientRect(hwnd, &mut r).is_ok() {
                let _ = self.controller.SetBounds(r);
            }
        }
    }
    pub fn focus(&self) {
        // SAFETY: as above.
        let _ = unsafe { self.controller.MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC) };
    }
    pub fn moved(&self) {
        // SAFETY: as above.
        let _ = unsafe { self.controller.NotifyParentWindowPositionChanged() };
    }
    pub fn say(&self, what: &str) {
        // SAFETY: as above.
        let _ = unsafe { self.view.PostWebMessageAsString(&HSTRING::from(what)) };
    }
    /// The page is asked for again (the server wasn't there).
    pub fn again(&self) {
        // SAFETY: as above.
        let _ = unsafe { self.view.Navigate(&HSTRING::from(&self.home)) };
    }
    pub fn close(&self) {
        // SAFETY: as above.
        let _ = unsafe { self.controller.Close() };
    }
}

/// What the window does when something happens in the page.
unsafe fn listen(view: &ICoreWebView2, hwnd: HWND, port: u16, home: &str) -> windows062::core::Result<()> {
    let mut token = 0;
    let ours = home.to_string();
    // SAFETY: as above; the handlers are kept by WebView2 and called on this thread.
    unsafe {
        view.add_DocumentTitleChanged(
            &DocumentTitleChangedEventHandler::create(Box::new(move |view, _| {
                if let Some(v) = view {
                    let _ = SetWindowTextW(hwnd, &HSTRING::from(text(|p| v.DocumentTitle(p))));
                }
                Ok(())
            })),
            &mut token,
        )?;
        let from = ours.clone();
        view.add_WebMessageReceived(
            &WebMessageReceivedEventHandler::create(Box::new(move |view, e| {
                // (Only the page itself: not a frame in it, nor another site.)
                if let Some(e) = e.filter(|e| text(|p| e.Source(p)).starts_with(&from)) {
                    let what = text(|p| e.TryGetWebMessageAsString(p));
                    match (what.strip_prefix("menu "), view) {
                        (Some(picked), _) => menu::answer(picked),
                        (None, Some(v)) if what == "inspect" => v.OpenDevToolsWindow()?,
                        _ => ask::ask(hwnd, &what),
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
        let from = ours.clone();
        view.add_PermissionRequested(
            &PermissionRequestedEventHandler::create(Box::new(move |_, e| {
                if let Some(e) = e.filter(|e| text(|p| e.Uri(p)).starts_with(&from)) {
                    e.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_NewWindowRequested(
            &NewWindowRequestedEventHandler::create(Box::new(move |_, e| {
                if let Some(e) = e {
                    let url = text(|p| e.Uri(p));
                    let web = url.starts_with("http://") || url.starts_with("https://");
                    // (A page on this computer, a download for one, opens as the page meant it.)
                    if web && !url.starts_with("http://127.0.0.1") && !url.starts_with("http://localhost") {
                        e.SetHandled(true)?;
                        ask::outside(port, url);
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(move |_, e| {
                let mut ok = Default::default();
                if let Some(e) = e {
                    e.IsSuccess(&mut ok)?;
                    let mut why = COREWEBVIEW2_WEB_ERROR_STATUS::default();
                    e.WebErrorStatus(&mut why)?;
                    let away = [
                        COREWEBVIEW2_WEB_ERROR_STATUS_CANNOT_CONNECT,
                        COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_ABORTED,
                        COREWEBVIEW2_WEB_ERROR_STATUS_CONNECTION_RESET,
                        COREWEBVIEW2_WEB_ERROR_STATUS_SERVER_UNREACHABLE,
                        COREWEBVIEW2_WEB_ERROR_STATUS_TIMEOUT,
                    ];
                    if !ok.as_bool() && away.contains(&why) {
                        SetTimer(Some(hwnd), 1, 1000, None);
                    }
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(move |_, _| {
                SetTimer(Some(hwnd), 1, 500, None);
                Ok(())
            })),
            &mut token,
        )?;
    }
    Ok(())
}
