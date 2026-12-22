// Reading and working the person's desktop through Windows UI Automation, as text: what's in a window (its
// buttons, fields and labels with their numbers) without a picture, and clicking, typing and pressing keys in it
// by those numbers (the tools in tools.rs, for the chats). A local model works the desktop cheaply this way: a
// window reads as a few hundred words for a fraction of a second, where a picture of the screen costs it about two
// seconds (own/screen). Pictures stay the fallback for what shows nothing as text: games, drawing canvases, remote
// desktop.
//
// Parts: node.rs (what a control is, as data of its own), read.rs (the tree, from UIA) and com.rs (COM around it), text.rs and diff.rs (the
// tree as words, and only what changed since the last read), plan.rs (a call's actions, checked), act.rs (running
// the chain) and doing.rs (what one action does) and spot.rs (at a
// spot of the window: clicking and drawing on a canvas), open.rs (opening pages and programs), window_tool.rs (closing,
// minimising or moving a whole window), point.rs and watch.rs (showing the
// person something, step by step) with overlay/ (the speech bubble and the lines on the screen), front.rs (the window is the one in front), input.rs and mouse.rs (the mouse and the keyboard), danger.rs (what a step would delete, looked at
// before it), expect.rs (what must be true after it), perms.rs (which programs
// the model may act in), state.rs (the last tree of each chat, the thinking of the next round), hotkey.rs (the stop key), list.rs (the
// open windows), tools.rs, tools_act.rs and guide.rs (the tools, and what the model is told).
//
// All of the COM work happens inside one `heavy` call on one thread and never leaves it (the tree a chat keeps is
// data of its own), and clicking and typing happen only once the person allowed the program (perms.rs). Windows
// only: elsewhere `ready()` is false and no tool is offered.
mod act;
mod com;
mod danger;
mod diff;
mod doing;
mod expect;
mod front;
mod guide;
mod hotkey;
mod input;
mod list;
#[cfg(all(test, windows))]
mod live;
#[cfg(all(test, windows))]
mod live_delete;
#[cfg(all(test, windows))]
mod live_paint;
mod mouse;
mod node;
mod open;
pub mod overlay;
mod perms;
mod plan;
mod point;
mod read;
mod spot;
mod state;
#[cfg(test)]
mod tests;
mod text;
mod tools;
mod tools_act;
mod watch;
mod window_tool;

pub use guide::desktop_guide;
pub use state::take_effort;
pub use tools::tools;

/// Whether the desktop can be read and acted on here (Windows only).
pub fn ready() -> bool {
    cfg!(windows)
}

/// Runs `f` with this thread per-monitor DPI aware (V2), like the screen capture (own/screen/capture.rs), so a
/// place in a window's tree is a place on the screen whatever the scaling is.
#[cfg(windows)]
pub fn aware<T>(f: impl FnOnce() -> T) -> T {
    #[link(name = "user32")]
    unsafe extern "system" {
        fn SetThreadDpiAwarenessContext(context: isize) -> isize;
    }
    let was = unsafe { SetThreadDpiAwarenessContext(-4) };
    let r = f();
    if was != 0 {
        unsafe { SetThreadDpiAwarenessContext(was) };
    }
    r
}
#[cfg(not(windows))]
pub fn aware<T>(f: impl FnOnce() -> T) -> T {
    f()
}
