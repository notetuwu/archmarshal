// Reading what Gmail hands back: senders, headers, and the parts of an email.
use crate::base::*;

pub struct Who {
    pub name: String,
    pub address: String,
}
/// "Ann Lee <ann@x.org>" as a name and an address.
pub fn sender(from: &str) -> Who {
    let address = match re!(r"<([^>]+)>\s*$").captures(from) {
        Some(c) => c[1].to_string(),
        None if from.contains('@') => from.to_string(),
        None => String::new(),
    };
    let address = js::trim(&address).to_string();
    let name = re!(r"\s*<[^>]*>\s*$").replace(from, "");
    let name = re!(r#"^"|"$"#).replace_all(&name, "");
    let name = js::trim(&name);
    Who { name: if name.is_empty() { address.clone() } else { name.to_string() }, address }
}
/// Gmail's few entities read, invisible marks taken out.
pub fn plain(s: &str) -> String {
    let s = re!(r"&(amp|lt|gt|quot|#39|nbsp);").replace_all(s, |c: &regex::Captures| {
        match &c[1] {
            "amp" => "&",
            "lt" => "<",
            "gt" => ">",
            "quot" => "\"",
            "#39" => "'",
            _ => " ",
        }
        .to_string()
    });
    let s = re!("[\u{200B}-\u{200F}\u{034F}]").replace_all(&s, "");
    js::trim(&s).to_string()
}
/// `String(v || "")` of a value Gmail sent.
pub fn str_of(v: Option<&Value>) -> String {
    match v {
        Some(v) if js::truthy(v) => js::text(v),
        _ => String::new(),
    }
}
fn header_raw(headers: Option<&Value>, name: &str) -> Option<String> {
    headers?
        .as_array()?
        .iter()
        .find(|h| js::text(h.get("name").unwrap_or(&Value::Null)).to_lowercase() == name)
        .map(|h| str_of(h.get("value")))
}
/// A header of an email (`name` in small letters), as plain text.
pub fn header(m: &Value, name: &str) -> String {
    plain(&header_raw(m.get("payload").and_then(|p| p.get("headers")), name).unwrap_or_default())
}
/// Every part of an email, the whole first, then each in order, depth first.
pub fn parts_of(m: &Value) -> Vec<&Value> {
    fn walk<'a>(p: Option<&'a Value>, out: &mut Vec<&'a Value>) {
        let Some(p) = p.filter(|p| js::truthy(p)) else { return };
        out.push(p);
        for c in p.get("parts").and_then(Value::as_array).into_iter().flatten() {
            walk(Some(c), out);
        }
    }
    let mut out = vec![];
    walk(m.get("payload"), &mut out);
    out
}
/// The name a part is shown under inside the email's own text ("cid:…"), if it has one.
pub fn content_id(p: &Value) -> String {
    let id = header_raw(p.get("headers"), "content-id").unwrap_or_default();
    re!(r"^<|>$").replace_all(&id, "").into_owned()
}
/// A part's file name, when it has one (Gmail's "" is none).
pub fn filename(p: &Value) -> String {
    str_of(p.get("filename"))
}
/// Buffer.from(s, "base64url"): either alphabet, what isn't one left out, padding or none.
pub fn unbase64(s: &str) -> Vec<u8> {
    use base64::Engine;
    let clean: String = s
        .chars()
        .take_while(|c| *c != '=')
        .filter_map(|c| match c {
            '-' => Some('+'),
            '_' => Some('/'),
            c if c.is_ascii_alphanumeric() || c == '+' || c == '/' => Some(c),
            _ => None,
        })
        .collect();
    // (A last lone character carries no whole byte: Node leaves it out.)
    let clean = if clean.len() % 4 == 1 { &clean[..clean.len() - 1] } else { &clean[..] };
    let engine = base64::engine::GeneralPurpose::new(
        &base64::alphabet::STANDARD,
        base64::engine::GeneralPurposeConfig::new()
            .with_decode_allow_trailing_bits(true)
            .with_decode_padding_mode(base64::engine::DecodePaddingMode::Indifferent),
    );
    engine.decode(clean).unwrap_or_default()
}
/// A list split at these marks where they're outside "quotes" (each one followed by an even number of quotes).
pub fn split_outside_quotes(s: &str, marks: &[char]) -> Vec<String> {
    let mut quotes_after = s.matches('"').count();
    let (mut out, mut from) = (vec![], 0);
    for (i, c) in s.char_indices() {
        if c == '"' {
            quotes_after -= 1;
        } else if marks.contains(&c) && quotes_after % 2 == 0 {
            out.push(s[from..i].to_string());
            from = i + c.len_utf8();
        }
    }
    out.push(s[from..].to_string());
    out
}
