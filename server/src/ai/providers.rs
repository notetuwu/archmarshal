// Where models come from: Ollama, Strata, other local servers on their usual ports, the services reached with a key,
// Claude Code, and servers added by hand. Read from the settings each time.
use crate::shared::network::{ModelPlace, ServerKind, place_of_server};
use crate::shared::types::{CloudId, Provider, ProviderKind};

/// The services reached with a key: name, address.
pub fn cloud(id: CloudId) -> (&'static str, &'static str) {
    match id {
        CloudId::Gemini => ("Google Gemini", "https://generativelanguage.googleapis.com/v1beta/openai"),
        CloudId::Anthropic => ("Anthropic", "https://api.anthropic.com/v1"),
        CloudId::Openai => ("OpenAI", "https://api.openai.com/v1"),
        CloudId::Openrouter => ("OpenRouter", "https://openrouter.ai/api/v1"),
    }
}
/// Local servers that speak the OpenAI API, on their usual ports (the trip planner looks in the same places).
pub const KNOWN_LOCAL: &[(&str, &str, &str)] = &[
    ("lmstudio", "LM Studio", "http://127.0.0.1:1234"),
    ("llamacpp", "llama.cpp / LocalAI", "http://127.0.0.1:8080"),
    ("jan", "Jan", "http://127.0.0.1:1337"),
    ("vllm", "vLLM", "http://127.0.0.1:8000"),
    ("koboldcpp", "KoboldCpp", "http://127.0.0.1:5001"),
    ("textgen", "text-generation-webui", "http://127.0.0.1:5000"),
    ("gpt4all", "GPT4All", "http://127.0.0.1:4891"),
];
/// The local servers with places of their own in Settings; all but the first list models that aren't loaded too.
pub const OWN: [&str; 3] = ["ollama", "strata", "basalt"];
pub fn known_local() -> &'static [(&'static str, &'static str, &'static str)] {
    KNOWN_LOCAL
}
pub fn is_local_url(u: &str) -> bool {
    re!(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(/|$)").is_match(u)
}

/// A place for Ollama or Strata at the address set: on this computer, or (when the address was pointed elsewhere)
/// another computer of the person's. Never "online": they're the person's own servers.
fn own_place(url: &str) -> ModelPlace {
    if is_local_url(url) { ModelPlace::Here } else { ModelPlace::Network }
}
fn provider(id: &str, kind: ProviderKind, name: &str, base_url: String, place: ModelPlace) -> Provider {
    Provider {
        id: id.into(),
        kind,
        name: name.into(),
        base_url,
        api_key: None,
        local: place == ModelPlace::Here,
        place,
        cloud: None,
    }
}

/// Everywhere models can come from, as the settings stand.
pub fn providers() -> Vec<Provider> {
    let s = crate::store::read_settings();
    let ai = &s.ai;
    let mut out = vec![
        provider("ollama", ProviderKind::Ollama, "Ollama", ai.ollama_url.clone(), own_place(&ai.ollama_url)),
        // Strata (Settings installs it, and gets and runs its models): the model it serves, over the OpenAI chat API.
        provider("strata", ProviderKind::Openai, "Strata", format!("{}/v1", ai.strata_url), own_place(&ai.strata_url)),
        // Basalt (an install on this computer, started from Settings or by hand), over the OpenAI chat API.
        provider("basalt", ProviderKind::Openai, "Basalt", format!("{}/v1", ai.basalt_url), own_place(&ai.basalt_url)),
    ];
    // (Strata's usual port is llama.cpp's too: what answers there is listed once, as Strata.)
    if ai.find_local {
        for (id, name, base) in KNOWN_LOCAL.iter().filter(|(_, _, b)| *b != ai.strata_url) {
            out.push(provider(id, ProviderKind::Openai, name, format!("{base}/v1"), ModelPlace::Here));
        }
    }
    for id in CloudId::ALL {
        let Some(key) = ai.keys.get(id).filter(|k| !k.is_empty()) else { continue };
        let (name, base) = cloud(*id);
        out.push(Provider {
            api_key: Some(key.clone()),
            cloud: Some(*id),
            ..provider(id.as_str(), ProviderKind::Openai, name, base.into(), ModelPlace::Online)
        });
    }
    // Claude Code, when it's on this computer: the person's Claude plan, no key.
    if crate::claude::find_claude().is_some() {
        out.push(provider("claude-code", ProviderKind::Claude, "Claude Code", String::new(), ModelPlace::Online));
    }
    // Servers added by hand: on this computer, on another computer of the person's (Settings → Local models → Other
    // computers), or online (Settings → Online models → Other servers).
    for sv in &ai.servers {
        let place = place_of_server(&sv.base_url, sv.own);
        let kind = match sv.kind {
            Some(ServerKind::Ollama) => ProviderKind::Ollama,
            _ => ProviderKind::Openai,
        };
        out.push(Provider {
            api_key: sv.api_key.clone(),
            ..provider(&sv.id, kind, &sv.name, sv.base_url.clone(), place)
        });
    }
    out
}

/// A model as chats name it ("<provider id>::<model>"), found.
pub fn find_model(id: &str) -> Option<super::Found> {
    let at = id.find("::").filter(|at| *at > 0)?;
    let provider = providers().into_iter().find(|p| p.id == id[..at])?;
    Some(super::Found { provider, model: id[at + 2..].to_string() })
}
