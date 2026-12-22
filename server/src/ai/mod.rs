// Talking to models. Where they come from, as in the trip planner: Ollama, other local servers found on their usual
// ports, the four services reached with an API key, and any server added by hand. Ollama is asked through its own
// API; everything else through the OpenAI chat API, which they all speak. One call streams one answer: text and
// thinking as they come, and the tools the model wants to call.
// Parts: providers.rs (where models come from), models.rs and list.rs (their lists), http.rs, ollama.rs, openai.rs.
mod collate;
#[cfg(test)]
pub mod fake;
mod gemini;
#[cfg(test)]
mod gemini_tests;
mod http;
mod leaked;
mod list;
mod models;
mod ollama;
mod openai;
mod openai_body;
mod pieces;
mod providers;
#[cfg(test)]
mod tests;

use crate::base::*;
use crate::shared::types::*;

pub use collate::locale_compare;
pub use http::{fetch_err, get_json, key_header, lines};
pub use list::{NETWORK_MENU_MS, list_models};
pub use models::{NETWORK_LIST_MS, key_models};
pub use providers::{KNOWN_LOCAL, cloud, find_model, is_local_url, known_local, providers};

/// A delta of text as it's written.
pub type OnText = Rc<dyn Fn(&str)>;
#[derive(Clone, Debug, Default)]
pub struct ToolDef {
    pub name: String,
    pub description: String,
    pub parameters: Value,
}
#[derive(Clone, Debug, Default)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    pub args: Map<String, Value>,
    /// What the service gave with the call and wants back with it (Gemini's thought signature: ai/gemini.rs).
    pub extra: Option<Value>,
}
#[derive(Clone, Debug, Default)]
pub struct Answer {
    pub text: String,
    pub tool_calls: Vec<ToolCall>,
}
/// What a model is asked.
#[derive(Clone)]
pub struct Ask {
    pub provider: Provider,
    pub model: String,
    pub messages: Rc<Vec<ModelMessage>>,
    pub tools: Rc<Vec<ToolDef>>,
    pub signal: Signal,
    pub on_text: OnText,
    pub on_thinking: OnText,
    /// The model is told not to think (conversation mode's "Let it think" off). A server that can't switch it off is
    /// left as it is; the caller then leaves the thinking out of the answer.
    pub no_think: bool,
    /// How much it thinks, when that isn't the settings' level.
    pub level: Option<StrataEffort>,
    /// At most this many tokens written.
    pub most: Option<i64>,
}
impl Ask {
    /// A question without tools, whose words nobody waits for.
    pub fn plain(provider: Provider, model: &str, messages: Vec<ModelMessage>, signal: Signal) -> Ask {
        Ask {
            provider,
            model: model.into(),
            messages: Rc::new(messages),
            tools: Rc::default(),
            signal,
            on_text: Rc::new(|_| {}),
            on_thinking: Rc::new(|_| {}),
            no_think: false,
            level: None,
            most: None,
        }
    }
}
/// A model as chats name it ("<provider id>::<model>"), found.
#[derive(Clone, Debug)]
pub struct Found {
    pub provider: Provider,
    pub model: String,
}
/// Asks a model. Fails with kind "NoToolsError" when it can't use the tools it was given.
pub async fn ask_model(a: Ask) -> Res<Answer> {
    match a.provider.kind {
        ProviderKind::Ollama => ollama::ask_ollama(a).await,
        ProviderKind::Claude => crate::claude::ask_claude(a).await,
        ProviderKind::Openai => openai::ask_openai(a).await,
    }
}
