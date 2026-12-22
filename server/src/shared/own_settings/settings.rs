// The whole table of settings a chat may read and change, in the order Settings shows them, gathered from its parts
// once.
use super::basalt::basalt;
use super::chat::chat;
use super::claude::claude;
use super::conversation::conversation;
use super::editor::editor;
use super::general::{general, updates};
use super::layout::layout;
use super::local_models::local_models;
use super::look::look;
use super::types::{SettingDef, SettingWhere};
use super::voice::voice;
use std::sync::LazyLock;

pub(super) static SETTINGS: LazyLock<Vec<SettingDef>> = LazyLock::new(|| {
    [
        local_models(),
        basalt(),
        claude(),
        chat(),
        voice(),
        conversation(),
        editor(),
        general(),
        look(),
        layout(),
        updates(),
    ]
    .concat()
});

/// The browser-kept ones' ids (what the page reports with each turn).
pub(super) static BROWSER_IDS: LazyLock<Vec<&'static str>> =
    LazyLock::new(|| SETTINGS.iter().filter(|s| s.at == SettingWhere::Browser).map(|s| s.id).collect());
