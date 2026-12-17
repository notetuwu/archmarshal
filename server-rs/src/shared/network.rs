// Where a model server is, from its address: on this computer, on the person's own network (another computer of
// theirs: a Raspberry Pi, a desktop with a graphics card, a machine reached over Tailscale), or online (a service on
// the internet). Used by the server (server/ai/) to decide what a model may be sent and how long to wait for it, and
// by the page to put a server in the right list. docs/models-on-other-computers.md says how to set one up.

str_enum! {
    /// "here": this computer. "network": another computer of the person's (Archmarshal never starts it; it's used
    /// when it answers). "online": a service on the internet.
    pub enum ModelPlace { Here = "here", Network = "network", Online = "online" }
}
str_enum! {
    /// What a server on another computer speaks: Ollama's own API, or the OpenAI chat API (llama.cpp's server, LM
    /// Studio, vLLM, a gateway…).
    pub enum ServerKind { Ollama = "ollama", Openai = "openai" }
}

/// The host of an address ("" when it isn't one), lower case, without the brackets of an IPv6 address.
pub fn host_of(url: &str) -> String {
    match url::Url::parse(url) {
        Ok(u) => u.host_str().unwrap_or("").to_lowercase().trim_start_matches('[').trim_end_matches(']').to_string(),
        Err(_) => String::new(),
    }
}

fn ipv4(host: &str) -> Option<[u32; 4]> {
    let c = re!(r"^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$").captures(host)?;
    let n = [1, 2, 3, 4].map(|i| c[i].parse::<u32>().unwrap_or(999));
    n.iter().all(|x| *x <= 255).then_some(n)
}

/// Where a host is: loopback is this computer; private, link-local and Tailscale addresses and local names are the
/// person's network; anything else is online.
pub fn place_of_host(host: &str) -> ModelPlace {
    let h = host.to_lowercase();
    let h = h.strip_prefix('[').unwrap_or(&h);
    let h = h.strip_suffix(']').unwrap_or(h);
    let h = h.strip_suffix('.').unwrap_or(h);
    if h.is_empty() {
        return ModelPlace::Online;
    }
    if h == "localhost" || h.ends_with(".localhost") || h == "::1" || h == "0:0:0:0:0:0:0:1" {
        return ModelPlace::Here;
    }
    if let Some([a, b, ..]) = ipv4(h).or_else(|| h.strip_prefix("::ffff:").and_then(ipv4)) {
        if a == 127 {
            return ModelPlace::Here;
        }
        if a == 10 || (a == 172 && (16..=31).contains(&b)) || (a == 192 && b == 168) {
            return ModelPlace::Network;
        }
        if a == 169 && b == 254 {
            return ModelPlace::Network;
        }
        // (Tailscale hands out 100.64.0.0/10: the person's own machines, wherever they are.)
        if a == 100 && (64..=127).contains(&b) {
            return ModelPlace::Network;
        }
        return ModelPlace::Online;
    }
    if h.contains(':') {
        // IPv6: unique-local fc00::/7 and link-local fe80::/10.
        if re!(r"^f[cd][0-9a-f]{0,2}:").is_match(h) || re!(r"^fe[89ab][0-9a-f]?:").is_match(h) {
            return ModelPlace::Network;
        }
        return ModelPlace::Online;
    }
    if !h.contains('.') || re!(r"\.(local|lan|home\.arpa|internal|ts\.net)$").is_match(h) {
        return ModelPlace::Network;
    }
    ModelPlace::Online
}

pub fn place_of_url(url: &str) -> ModelPlace {
    place_of_host(&host_of(url))
}

/// The root of a server and the path typed after it (see loose_address).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Address {
    pub root: String,
    pub path: String,
}
/// An address as it was typed ("raspberrypi.local", "192.168.1.50:11434", "http://pi:8080/v1/") made into the root
/// of the server ("http://raspberrypi.local", "http://192.168.1.50:11434", "http://pi:8080"), and the path typed
/// after it when that is more than "/v1" (a gateway's "/api/openai/v1"). None: it isn't an address.
pub fn loose_address(typed: &str) -> Option<Address> {
    let mut s = crate::base::js::trim(typed).to_string();
    if s.is_empty() || re!(r"\s").is_match(&s) {
        return None;
    }
    if !re!(r"(?i)^[a-z][a-z0-9+.-]*://").is_match(&s) {
        s = format!("http://{s}");
    }
    let u = url::Url::parse(&s).ok()?;
    if u.scheme() != "http" && u.scheme() != "https" {
        return None;
    }
    let host = u.host_str().filter(|h| !h.is_empty())?;
    let root = match u.port() {
        Some(p) => format!("{}://{host}:{p}", u.scheme()),
        None => format!("{}://{host}", u.scheme()),
    };
    let path = u.path().trim_end_matches('/');
    // (What the person may have copied from the server's own page: its API's place, not part of where it is.)
    let path = re!(r"/(chat/completions|models|api/tags|api/chat)$").replace(path, "").into_owned();
    let path = if path == "/v1" || path == "/api" { String::new() } else { path };
    Some(Address { root, path })
}

/// The address a server is asked at, by what it speaks: Ollama at its root, an OpenAI-compatible one at ".../v1"
/// (or the path that was typed, for a gateway).
pub fn base_for(kind: ServerKind, a: &Address) -> String {
    match kind {
        ServerKind::Ollama => format!("{}{}", a.root, a.path),
        _ if a.path.is_empty() => format!("{}/v1", a.root),
        _ if re!(r"/v[0-9]+$").is_match(&a.path) => format!("{}{}", a.root, a.path),
        _ => format!("{}{}/v1", a.root, a.path),
    }
}

/// A key over plain http to a place that isn't the person's own: worth a warning (not a stop).
pub fn key_in_the_open(url: &str, has_key: bool) -> bool {
    has_key && re!(r"(?i)^http:").is_match(url) && place_of_url(url) == ModelPlace::Online
}

/// Where a server added by hand is: as the person said ("this is my own computer", or not), else as its address
/// shows. An address on this computer stays "here" whatever was said.
pub fn place_of_server(base_url: &str, own: Option<bool>) -> ModelPlace {
    let at = place_of_url(base_url);
    match (at, own) {
        (ModelPlace::Here, _) => ModelPlace::Here,
        (_, Some(true)) => ModelPlace::Network,
        (_, Some(false)) => ModelPlace::Online,
        _ => at,
    }
}

#[cfg(test)]
#[path = "network_tests.rs"]
mod tests;
