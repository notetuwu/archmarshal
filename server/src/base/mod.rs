// What every part of the server stands on: errors, JavaScript's rules for text and patterns (the port keeps them), tasks
// and cancelling, requests and answers, WebSockets, the HTTP client, other programs, and files.
#[macro_use]
pub mod err;
#[macro_use]
pub mod re;
pub mod client;
pub mod files;
pub mod job;
pub mod js;
pub mod kill;
pub mod knock;
pub mod natural;
pub mod proc;
pub mod reply;
pub mod req;
pub mod serve;
pub mod signal;
pub mod task;
pub mod ws;

pub use err::{Fail, Res};
pub use reply::{Handled, Out, Reply};
pub use req::Req;
pub use signal::Signal;
pub use task::{Timer, after, every, go, heavy, sleep};

pub use serde_json::{Map, Value, json};
pub use std::rc::Rc;
/// A future of this thread's, boxed (what a stored async callback returns).
pub type Soon<T> = futures_util::future::LocalBoxFuture<'static, T>;
