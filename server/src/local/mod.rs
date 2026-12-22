// The one gate an added app's request for a model goes through (app_share hands out the addresses; http has the
// routes). Two models at once on this computer don't fit the graphics card and can bring the computer down, and the
// model servers don't know of each other: Strata keeps its model loaded while Ollama loads another at a request. So an
// app asks here first, and Archmarshal's own chats do too: the model that was picked takes the place of the one that is
// loaded, once that one is out and only when a person asked for an answer. Work that starts by itself changes nothing.
// Parts: loaded.rs (what's loaded, taking it out), room.rs (making room), apps.rs (what apps ask). A refusal because
// another model stays loaded is a Fail of the kind "LocalBusy".
mod apps;
mod loaded;
mod room;
#[cfg(test)]
mod tests;

pub use apps::{chat_for_app, models_for_app, provider_at, ready_request};
pub use loaded::{in_use, loaded_local, unload};
pub use room::{ready_for_app, room_for, room_for_basalt, room_for_strata};

/// A model that's loaded on this computer.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Loaded {
    pub provider_id: String,
    pub provider: String,
    pub model: String,
}
