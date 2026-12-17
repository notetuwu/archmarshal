// What passes between the page and a language server: the protocol's "Content-Length" frames taken off its output
// and put on its input, and the first message (initialize) completed with what this side knows.
use super::servers::Server;
use crate::base::*;
use std::path::Path;

/// The messages complete in what the server wrote so far ("Content-Length: n\r\n…\r\n\r\n" and then n bytes of JSON,
/// over and over); what's left of `buf` waits for more.
pub fn frames(buf: &mut Vec<u8>) -> Vec<String> {
    let mut out = vec![];
    let mut at = 0;
    loop {
        let rest = &buf[at..];
        let Some(end) = rest.windows(4).position(|w| w == b"\r\n\r\n") else { break };
        let head = String::from_utf8_lossy(&rest[..end]);
        let len = re!(r"(?i)content-length:\s*(\d+)").captures(&head).and_then(|c| c[1].parse::<usize>().ok());
        let Some(len) = len else {
            at += end + 4;
            continue;
        };
        if rest.len() < end + 4 + len {
            break;
        }
        out.push(String::from_utf8_lossy(&rest[end + 4..end + 4 + len]).into_owned());
        at += end + 4 + len;
    }
    buf.drain(..at);
    out
}
/// A message for the server's input.
pub fn frame(text: &str) -> bytes::Bytes {
    format!("Content-Length: {}\r\n\r\n{text}", text.len()).into()
}

/// The first message says how to start: what this side knows goes in (the folder as the one folder of the work, so
/// servers that want a list have one, and where TypeScript's own is). None: it isn't that message.
pub fn initialize(text: &str, s: &Server, root: &Path) -> Option<String> {
    if !text.contains("\"initialize\"") {
        return None;
    }
    let mut m: Value = serde_json::from_str(text).ok()?;
    let m = m.as_object_mut()?;
    if m.get("method").and_then(Value::as_str) != Some("initialize") {
        return None;
    }
    let was = m.get("params").cloned().unwrap_or(Value::Null);
    let mut params = was.as_object().cloned().unwrap_or_default();
    params.insert("processId".into(), json!(std::process::id()));
    let folders = match was.get("workspaceFolders") {
        Some(f) if !f.is_null() => f.clone(),
        _ => {
            let mut one = Map::new();
            if let Some(uri) = was.get("rootUri") {
                one.insert("uri".into(), uri.clone());
            }
            let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            one.insert("name".into(), name.into());
            json!([one])
        }
    };
    params.insert("workspaceFolders".into(), folders);
    if let Some(init) = s.init {
        let mut options = init().as_object().cloned().unwrap_or_default();
        if let Some(Value::Object(own)) = was.get("initializationOptions") {
            options.extend(own.clone());
        }
        params.insert("initializationOptions".into(), Value::Object(options));
    }
    m.insert("params".into(), Value::Object(params));
    Some(js::json(m))
}
