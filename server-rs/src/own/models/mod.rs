// Archmarshal's own tools: the models. Which there are and what each is doing (which run on this computer, which is
// loaded, how full this chat's context is), Strata's model started, stopped and started again with its context and
// thinking (the routes behind Settings → Local models → Strata, server/strata/), Ollama started (server/ollama/: it
// loads and lets go of its models by itself, so starting it is all that's done by hand), and the model of the chat
// that asks (the page's model menu, told through the turn: ChatEvent "setting"). The model a new chat starts with is
// a setting (settings/download.rs, model_default). Everything reaches the rest through reach.rs.
//
// A local model that starts or stops fills or frees the graphics card, and a chat working with it right now would be
// cut off: that's said in the question, and refused while one works unless the user's own words said to go ahead.
mod helpers;
mod list;
mod local;
mod local_again;
mod pick;
mod strata_state;
mod switch;

pub use pick::{chat_model, pick_model};

pub fn tools() -> Vec<super::tools::OwnTool> {
    vec![
        list::list(),
        switch::switch_chat(),
        local::start(),
        local::stop(),
        local_again::restart(),
        local_again::ollama_start(),
    ]
}

#[cfg(test)]
pub(crate) mod tests;
