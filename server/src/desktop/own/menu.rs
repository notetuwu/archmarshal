// Right-clicks in a page within the page (an app's): Archmarshal's own page can't see those, so the window tells it of
// them and it draws its menu there (src/ContextMenu/native.ts). What's picked for the text is done by WebView2, which
// waits for the answer. Its own menu never shows.
use super::web::text;
use serde_json::json;
use std::cell::RefCell;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::*;
use windows062::Win32::Foundation::POINT;
use windows062::core::{BOOL, HSTRING, Interface, Result};

/// What the menu may offer for the text, by the names WebView2 gives its own entries.
const KNOWN: [&str; 4] = ["cut", "copy", "paste", "selectAll"];

/// A right-click that waits for the page's answer.
struct Asked {
    args: ICoreWebView2ContextMenuRequestedEventArgs,
    wait: ICoreWebView2Deferral,
    can: Vec<(String, i32)>,
}
thread_local!(static ASKED: RefCell<Option<Asked>> = const { RefCell::new(None) });

/// What was picked ("": nothing): done where the click was.
pub fn answer(picked: &str) {
    let Some(a) = ASKED.with(|x| x.borrow_mut().take()) else { return };
    // SAFETY: WebView2's own calls, on the thread its window is on.
    unsafe {
        if let Some((_, id)) = a.can.iter().find(|(name, _)| name == picked) {
            let _ = a.args.SetSelectedCommandId(*id);
        }
        let _ = a.wait.Complete();
    }
}

/// Which of the known entries can be used there, with the numbers WebView2 knows them by.
unsafe fn offered(args: &ICoreWebView2ContextMenuRequestedEventArgs) -> Result<Vec<(String, i32)>> {
    // SAFETY: as above.
    unsafe {
        let items = args.MenuItems()?;
        let (mut n, mut can) = (0, vec![]);
        items.Count(&mut n)?;
        for i in 0..n {
            let item = items.GetValueAtIndex(i)?;
            let name = text(|p| item.Name(p));
            let (mut on, mut id) = (BOOL::default(), 0);
            item.IsEnabled(&mut on)?;
            item.CommandId(&mut id)?;
            if on.as_bool() && KNOWN.contains(&name.as_str()) {
                can.push((name, id));
            }
        }
        Ok(can)
    }
}

pub unsafe fn listen(view: &ICoreWebView2) -> Result<()> {
    let mut token = 0;
    // SAFETY: as above; the handler is kept by WebView2 and called on this thread.
    unsafe {
        view.cast::<ICoreWebView2_11>()?.add_ContextMenuRequested(
            &ContextMenuRequestedEventHandler::create(Box::new(move |view, args| {
                let (Some(view), Some(args)) = (view, args) else { return Ok(()) };
                args.SetHandled(true)?;
                answer("");
                let target = args.ContextMenuTarget()?;
                let mut main = BOOL::default();
                target.IsRequestedForMainFrame(&mut main)?;
                // (The page itself took it already, or left it alone on purpose.)
                if main.as_bool() {
                    return Ok(());
                }
                let (can, mut at) = (offered(&args)?, POINT::default());
                args.Location(&mut at)?;
                let says = json!({
                    "x": at.x, "y": at.y,
                    "can": can.iter().map(|(name, _)| name).collect::<Vec<_>>(),
                    "link": text(|p| target.LinkUri(p)),
                });
                let wait = args.GetDeferral()?;
                ASKED.with(|x| *x.borrow_mut() = Some(Asked { args, wait, can }));
                view.PostWebMessageAsString(&HSTRING::from(format!("menu {says}")))
            })),
            &mut token,
        )
    }
}
