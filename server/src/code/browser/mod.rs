// A browser of its own for a code chat, so the model can look at what it builds: open a page, take a picture of it,
// click, type, press keys, drag, read what's written and what the console says (the tools of code/mcp).
//
// It is Microsoft Edge without a window (Chrome if there's no Edge), one per chat, started when first used and ended
// after three idle minutes, when asked (close_browser) and with the server (end_all). It is driven over the DevTools
// protocol on a port of its own, through a WebSocket: nothing is installed for it. Only pages on this computer are
// opened (localhost, 127.0.0.1, a file in the chat's folders); a page that leads elsewhere is left again.
// Every call waits for the page to settle (nothing loading for a moment, five seconds at most) and none can hang:
// each step to the browser has its own time limit. Each start gets a new folder (its profile) and a port the browser
// picks itself, so other browsers and other copies of Archmarshal can't get in its way; when it can't be started, the
// model is told plainly that it's not its fault and not to try again (start.rs).
//
// Errors the model is told as they are have the kind "BrowserSays". The scripts run in the page are the
// TypeScript's own, word for word (*.txt).

mod act;
mod check;
mod confirm;
mod connect;
mod debug_port;
mod heard;
mod inspect;
mod keys;
mod launch;
mod look;
mod open;
mod pages;
mod processes;
mod protocol;
mod read;
mod session;
mod shot;
mod start;
mod state;
#[cfg(test)]
mod tests;
mod typing;

pub use act::{click, scroll};
pub use check::{PageCheck, page_check};
pub use confirm::confirm;
pub use inspect::inspect;
pub use keys::{drag, keys};
pub use look::look;
pub use open::open;
pub use read::{console_of, text, viewport};
pub use session::{close_browser, end_all, pages_of};
pub use shot::{Shot, screenshot};
pub use typing::type_text;
