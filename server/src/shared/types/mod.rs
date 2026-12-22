// Types used by both the server and the page. (What apps speak is in protocol.)
// settings: settings and what they hold; models: models and apps as the page sees them; parts and part: the parts of
// a message; chat and event: chats, messages and a turn's events.
mod chat;
mod event;
mod models;
mod part;
mod parts;
mod settings;
mod settings_all;
mod side;

pub use chat::*;
pub use event::*;
pub use models::*;
pub use part::*;
pub use parts::*;
pub use settings::*;
pub use settings_all::*;
pub use side::*;

#[cfg(test)]
mod tests;
