// Settings and chats, kept as files in data/ next to the project (git-ignored). API keys stay in settings.json and
// never go to the page.
// Parts: paths.rs (where), defaults.rs and clean.rs (what settings may hold), settings.rs, chats.rs, and
// chat_index.rs with chat_info.rs (what each chat is without its messages, kept in memory for the lists).
mod chat_index;
mod chat_info;
mod chats;
mod clean;
mod clean_apps;
mod clean_side;
mod defaults;
mod light;
mod paths;
mod seen;
mod settings;
pub mod testing;

pub use chat_index::{chat_info, chat_infos};
pub use chat_info::ChatInfo;
pub use chats::{delete_chat, list_chats, new_chat, read_chat, write_chat};
pub use defaults::{STRATA_CTX, defaults};
pub use paths::{DATA, chat_file, chats_dir, data, settings_file};
pub use settings::{read_settings, settings_view, write_settings};
#[cfg(test)]
mod reality_tests;
#[cfg(test)]
mod tests;
