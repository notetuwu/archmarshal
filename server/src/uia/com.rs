// COM for one `heavy` call, and the read that needs nothing else of it: a window's tree without its elements.
use super::list::Win;
use super::node::Tree;
use super::read::walk;
use crate::base::*;
use windows::Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx, CoUninitialize};

/// COM started for this call and ended with it (a heavy worker is reused). Every start that worked is ended once, a
/// second one on the same thread too. Whoever calls `walk` holds one for as long as it holds the elements.
pub struct ComGuard(bool);
impl ComGuard {
    pub fn new() -> ComGuard {
        let hr = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
        ComGuard(hr.is_ok())
    }
}
impl Drop for ComGuard {
    fn drop(&mut self) {
        if self.0 {
            unsafe { CoUninitialize() };
        }
    }
}

/// The window's tree alone, for a read without actions (the elements are let go of before COM ends).
pub fn tree(win: &Win, all: bool) -> Res<Tree> {
    let _guard = ComGuard::new();
    let mut tree = walk(win, all)?.tree;
    // (Browsers and apps built on Chromium, like Obsidian, only work out their page's text once somebody asks, so the
    // first read of one shows its frame alone: asked again until the page is there, two seconds at most.)
    for _ in 0..5 {
        let chromium = tree.nodes.first().is_some_and(|n| n.class.starts_with("Chrome_WidgetWin"));
        if !chromium || tree.nodes.iter().any(|n| n.kind == "document") {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(400));
        tree = walk(win, all)?.tree;
    }
    Ok(tree)
}
