// Archmarshal's own tools: its settings, from the one table in shared/own_settings/. Reading them (settings_read),
// changing one (setting_change, asked with its title and the old and new value in plain words), downloading or
// removing a part (download_part: a language server, a voice-input model, the reading voices; "changes the
// computer"), and the model a new chat starts with (model_default). What the table's NEVER holds is refused before
// anything else, with where in Settings the person does it.
//
// Where each is kept: settings.json (store/), one of Archmarshal's own routes (reached over the loopback, reach.rs),
// or the browser. The browser's: the page sends what it has with each turn (TurnRequest.browser, kept here by chat
// with note_browser), and a change is a "setting" event of the chat's running turn, which the page that follows it
// carries out (src/ownSettings.ts). No new connection: the turn's own stream is the one the page already reads.
mod browser;
mod download;
mod read_change;
mod read_one;
mod say;
mod value;
mod which;
mod write_one;

pub use browser::note_browser;
pub use read_one::read_one;
pub use value::value_of;
pub use which::{never_of, setting_of};

pub fn tools() -> Vec<super::tools::OwnTool> {
    let problems = which::problems();
    if !problems.is_empty() {
        eprintln!("The settings a chat may change aren't offered: {}", problems.join("; "));
        return vec![];
    }
    vec![read_change::read(), read_change::change(), download::download(), download::default_model()]
}

#[cfg(test)]
pub(crate) mod stubs;
#[cfg(test)]
mod tests;
