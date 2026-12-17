// An email as compose made it, read back: who it's for, its subject and its plain text, and what Gmail was told beside it.
use crate::base::*;

/// Gmail's raw email (what compose makes): its fields and its plain text.
fn parse_raw(raw: &str) -> (String, String, String, String) {
    let head = raw.split("\r\n\r\n").next().unwrap_or("");
    let unfolded = re!(r"\r\n[ \t]+").replace_all(head, " ");
    let field = |name: &str| {
        let line = unfolded
            .split("\r\n")
            .find(|l| l.to_lowercase().starts_with(&format!("{}:", name.to_lowercase())))
            .unwrap_or("");
        decode_words(&re!(r"^[^:]*:\s*").replace(line, ""))
    };
    let text = re!(
        r"Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n([A-Za-z0-9+/=\r\n]+)"
    )
    .captures(raw)
    .map(|c| c[1].to_string())
    .unwrap_or_default();
    let text = String::from_utf8_lossy(&crate::google::parse::unbase64(&text)).into_owned();
    (field("To"), field("Cc"), field("Subject"), text)
}
fn decode_words(s: &str) -> String {
    let s = re!(r"(?i)=\?UTF-8\?B\?([^?]*)\?=\s*").replace_all(s, |c: &regex::Captures| {
        String::from_utf8_lossy(&crate::google::parse::unbase64(&c[1])).into_owned()
    });
    js::trim(&s).to_string()
}
pub fn unpack(body: &[u8]) -> (Value, (String, String, String, String)) {
    let s = String::from_utf8_lossy(body);
    let about = re!(r"application/json; charset=UTF-8\r\n\r\n([\s\S]*?)\r\n--")
        .captures(&s)
        .and_then(|c| serde_json::from_str::<Value>(&c[1]).ok())
        .unwrap_or_else(|| json!({}));
    let raw = re!(r"message/rfc822\r\n\r\n([\s\S]*)\r\n--[^\r\n]*--\r\n$")
        .captures(&s)
        .map(|c| c[1].to_string())
        .unwrap_or_default();
    (about, parse_raw(&raw))
}
